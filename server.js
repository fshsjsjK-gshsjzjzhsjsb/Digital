require("dotenv").config();
const express = require("express");
const http = require("http");
const session = require("express-session");
const MongoStore = require("connect-mongo");
const { MongoClient, ObjectId } = require("mongodb");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const QRCode = require("qrcode");
const { Server } = require("socket.io");
const { ThermalPrinter, PrinterTypes } = require("node-thermal-printer");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const client = new MongoClient(process.env.MONGODB_URI);
let db;
const slug = "digital-restaurant";
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave: false, saveUninitialized: false,
  store: process.env.MONGODB_URI ? MongoStore.create({ mongoUrl: process.env.MONGODB_URI, dbName: process.env.DB_NAME || "digital_menu" }) : undefined,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static("public"));

const col = name => db.collection(name);
const safeUser = u => ({ id: String(u._id), name: u.name, email: u.email, role: u.role });
const requireAuth = (req,res,next) => req.session.user ? next() : res.status(401).json({ error:"Please sign in." });
const requireRole = (...roles) => (req,res,next) => {
  if (!req.session.user) return res.status(401).json({ error:"Please sign in." });
  if (!roles.includes(req.session.user.role)) return res.status(403).json({ error:"Not permitted." });
  next();
};
const emitOrder = order => io.emit("order:update", order);

async function printTicket(order, { reprint=false } = {}) {
  const jobs = col("printJobs");
  const enabled = String(process.env.PRINTER_ENABLED || "false").toLowerCase() === "true";
  const printerInterface = String(process.env.PRINTER_INTERFACE || "").trim();
  const job = { orderId: order._id, orderNumber: order.orderNumber, status: enabled && printerInterface ? "printing" : "waiting_for_printer", attempts:0, createdAt:new Date(), reprint };
  const result = await jobs.insertOne(job);
  if (!enabled || !printerInterface) {
    return { success:false, waiting:true, jobId:String(result.insertedId), error:"Order saved. Connect and configure a kitchen printer, then retry this ticket." };
  }
  try {
    const printer = new ThermalPrinter({
      type: PrinterTypes.EPSON,
      interface: printerInterface,
      width: Number(process.env.PRINTER_WIDTH || 48),
      characterSet: "PC437_USA",
      removeSpecialCharacters: false,
      lineCharacter: "-"
    });
    const connected = await printer.isPrinterConnected();
    if (!connected) throw new Error("Printer is unreachable. Check printer connection and configuration.");
    printer.alignCenter();
    printer.bold(true);
    printer.println(process.env.RESTAURANT_NAME || "DIGITAL RESTAURANT");
    printer.bold(false);
    printer.println(reprint ? "KITCHEN COPY - REPRINT" : "KITCHEN ORDER");
    printer.drawLine();
    printer.alignLeft();
    printer.println("ORDER: " + order.orderNumber);
    printer.println("TABLE: " + (order.tableName || order.tableCode || "Walk-in"));
    printer.println("TIME: " + new Date(order.createdAt).toLocaleString());
    printer.drawLine();
    for (const item of order.items) {
      printer.bold(true);
      printer.println(item.quantity + " x " + item.name);
      printer.bold(false);
      if (item.notes) printer.println("  NOTE: " + item.notes);
    }
    printer.drawLine();
    if (order.notes) printer.println("ORDER NOTE: " + order.notes);
    printer.alignCenter();
    printer.println("Sent from Digital Menu");
    printer.cut();
    await printer.execute();
    await jobs.updateOne({ _id:result.insertedId }, { $set:{ status:"printed", printedAt:new Date() }, $inc:{ attempts:1 } });
    return { success:true, jobId:String(result.insertedId) };
  } catch (err) {
    await jobs.updateOne({ _id:result.insertedId }, { $set:{ status:"failed", error:err.message }, $inc:{ attempts:1 } });
    return { success:false, jobId:String(result.insertedId), error:err.message };
  }
}

app.get("/api/public/menu/:restaurantSlug", async (req,res) => {
  const restaurant = await col("restaurants").findOne({ slug:req.params.restaurantSlug }) || { name:process.env.RESTAURANT_NAME || "Digital Restaurant", currency:process.env.CURRENCY || "RWF" };
  const menu = await col("menuItems").find({ active:true }).sort({ category:1, name:1 }).toArray();
  res.json({ restaurant, menu });
});
app.post("/api/public/orders", async (req,res) => {
  try {
    const { tableCode, items, notes, customerName } = req.body;
    if (!Array.isArray(items) || !items.length || items.length > 40) return res.status(400).json({ error:"Your cart is empty or invalid." });
    const table = tableCode ? await col("tables").findOne({ code:String(tableCode), active:true }) : null;
    if (tableCode && !table) return res.status(400).json({ error:"This table QR code is not valid." });
    const ids = items.map(x => { if (!ObjectId.isValid(x.id)) throw new Error("Invalid menu item."); return new ObjectId(x.id); });
    const menu = await col("menuItems").find({ _id:{ $in:ids }, active:true }).toArray();
    if (menu.length !== new Set(ids.map(String)).size) return res.status(400).json({ error:"One or more items are unavailable." });
    const lines = items.map(input => {
      const item = menu.find(x => String(x._id) === String(input.id));
      const quantity = Math.max(1, Math.min(30, Number(input.quantity) || 1));
      return { menuItemId:item._id, name:item.name, price:item.price, quantity, notes:String(input.notes || "").slice(0,300), category:item.category || "Other" };
    });
    const order = {
      orderNumber:"D" + Date.now().toString().slice(-8),
      tableId:table?._id || null, tableCode:table?.code || null, tableName:table?.name || "Takeaway",
      customerName:String(customerName || "Guest").slice(0,80), items:lines,
      subtotal:lines.reduce((sum,x)=>sum+x.price*x.quantity,0),
      notes:String(notes || "").slice(0,500), status:"new", paymentStatus:"unpaid",
      createdAt:new Date(), updatedAt:new Date()
    };
    const saved = await col("orders").insertOne(order);
    order._id = saved.insertedId;
    emitOrder(order);
    const printing = await printTicket(order);
    res.status(201).json({ message:"Order received!", order:{ id:String(order._id), orderNumber:order.orderNumber, status:order.status }, printing });
  } catch (err) { res.status(400).json({ error:err.message || "Could not place order." }); }
});
app.get("/api/public/orders/:id", async (req,res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(404).json({error:"Order not found."});
  const order = await col("orders").findOne({ _id:new ObjectId(req.params.id) });
  if (!order) return res.status(404).json({error:"Order not found."});
  res.json({ orderNumber:order.orderNumber, status:order.status, items:order.items.map(i=>({name:i.name,quantity:i.quantity})) });
});

app.post("/api/auth/login", async (req,res) => {
  const email = String(req.body.email || "").toLowerCase().trim();
  const user = await col("users").findOne({ email, active:true });
  if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash))) return res.status(401).json({error:"Invalid email or password."});
  req.session.user = safeUser(user);
  res.json({ user:req.session.user });
});
app.post("/api/auth/logout", (req,res) => req.session.destroy(()=>res.json({success:true})));
app.get("/api/auth/me", (req,res) => res.json({user:req.session.user || null}));

app.get("/api/orders", requireRole("manager","chef","waiter","printer"), async (req,res) => {
  const filter = req.query.status ? {status:req.query.status} : {};
  res.json(await col("orders").find(filter).sort({createdAt:-1}).limit(150).toArray());
});
app.patch("/api/orders/:id/status", requireRole("manager","chef","waiter"), async (req,res) => {
  if (!ObjectId.isValid(req.params.id)) return res.status(400).json({error:"Invalid order."});
  const allowed = ["new","accepted","preparing","ready","served","cancelled"];
  if (!allowed.includes(req.body.status)) return res.status(400).json({error:"Invalid status."});
  const order = await col("orders").findOneAndUpdate({ _id:new ObjectId(req.params.id) }, { $set:{status:req.body.status,updatedAt:new Date()} }, { returnDocument:"after" });
  if (!order) return res.status(404).json({error:"Order not found."});
  emitOrder(order);
  res.json(order);
});
app.patch("/api/orders/:id/payment", requireRole("manager","waiter"), async (req,res) => {
  const status = req.body.paymentStatus;
  if (!["unpaid","paid","refunded"].includes(status) || !ObjectId.isValid(req.params.id)) return res.status(400).json({error:"Invalid payment update."});
  const order = await col("orders").findOneAndUpdate({_id:new ObjectId(req.params.id)},{$set:{paymentStatus:status,updatedAt:new Date()}},{returnDocument:"after"});
  if (!order) return res.status(404).json({error:"Order not found."});
  emitOrder(order); res.json(order);
});

app.get("/api/manager/summary", requireRole("manager"), async (req,res) => {
  const [orders, menuCount, staffCount, tableCount] = await Promise.all([
    col("orders").find({}).sort({createdAt:-1}).limit(500).toArray(),
    col("menuItems").countDocuments({}), col("users").countDocuments({active:true}), col("tables").countDocuments({active:true})
  ]);
  const today = new Date(); today.setHours(0,0,0,0);
  const todays = orders.filter(o=>new Date(o.createdAt)>=today);
  res.json({totalOrders:orders.length,todayOrders:todays.length,todaySales:todays.filter(o=>o.paymentStatus==="paid").reduce((s,o)=>s+o.subtotal,0),menuCount,staffCount,tableCount,recent:orders.slice(0,8)});
});
app.get("/api/manager/menu", requireRole("manager"), async (req,res)=>res.json(await col("menuItems").find({}).sort({category:1,name:1}).toArray()));
app.post("/api/manager/menu", requireRole("manager"), async (req,res)=>{
  const {name,description,category,price,imageUrl}=req.body;
  if (!name || !Number.isFinite(Number(price)) || Number(price)<0) return res.status(400).json({error:"Name and valid price are required."});
  const item={name:String(name).slice(0,100),description:String(description||"").slice(0,500),category:String(category||"Other").slice(0,60),price:Number(price),imageUrl:String(imageUrl||"").slice(0,1000),active:true,createdAt:new Date()};
  const r=await col("menuItems").insertOne(item); res.status(201).json({...item,_id:r.insertedId});
});
app.patch("/api/manager/menu/:id", requireRole("manager"), async (req,res)=>{
  if(!ObjectId.isValid(req.params.id)) return res.status(400).json({error:"Invalid item."});
  const allowed=["name","description","category","price","imageUrl","active"];
  const update={}; for(const k of allowed) if(req.body[k]!==undefined) update[k]=k==="price"?Number(req.body[k]):req.body[k];
  await col("menuItems").updateOne({_id:new ObjectId(req.params.id)},{$set:update});
  res.json({success:true});
});
app.get("/api/manager/tables", requireRole("manager","waiter"), async(req,res)=>res.json(await col("tables").find({}).toArray()));
app.post("/api/manager/tables", requireRole("manager"), async(req,res)=>{
  const name=String(req.body.name||"").trim(); if(!name) return res.status(400).json({error:"Table name required."});
  const code=require("crypto").randomBytes(5).toString("hex");
  const table={name,code,active:true,createdAt:new Date()};
  const r=await col("tables").insertOne(table); res.status(201).json({...table,_id:r.insertedId,qrUrl:await QRCode.toDataURL((process.env.PUBLIC_BASE_URL||"http://localhost:3000")+"/?table="+code)});
});
app.get("/api/manager/tables/:id/qr", requireRole("manager"), async(req,res)=>{
  if(!ObjectId.isValid(req.params.id)) return res.status(400).json({error:"Invalid table."});
  const table=await col("tables").findOne({_id:new ObjectId(req.params.id)});
  if(!table) return res.status(404).json({error:"Table not found."});
  res.json({qrUrl:await QRCode.toDataURL((process.env.PUBLIC_BASE_URL||"http://localhost:3000")+"/?table="+table.code)});
});
app.post("/api/manager/staff", requireRole("manager"), async(req,res)=>{
  const {name,email,password,role}=req.body;
  if(!name||!email||!password||!["manager","chef","waiter","printer"].includes(role)) return res.status(400).json({error:"Complete all staff fields with a valid role."});
  const normalized=String(email).toLowerCase().trim();
  if(await col("users").findOne({email:normalized})) return res.status(409).json({error:"Email already exists."});
  const user={name:String(name).slice(0,100),email:normalized,passwordHash:await bcrypt.hash(password,12),role,active:true,createdAt:new Date()};
  const r=await col("users").insertOne(user); res.status(201).json(safeUser({...user,_id:r.insertedId}));
});
app.get("/api/manager/staff", requireRole("manager"), async(req,res)=>res.json((await col("users").find({}, {projection:{passwordHash:0}}).toArray()).map(safeUser)));

app.get("/api/printer/status", requireRole("manager","printer"), async(req,res)=>{
  const enabled=String(process.env.PRINTER_ENABLED||"false").toLowerCase()==="true";
  const printerInterface=String(process.env.PRINTER_INTERFACE||"").trim();
  if(!enabled || !printerInterface) return res.json({configured:false,connected:false,type:process.env.PRINTER_TYPE||"network",interface:"Not configured",message:"No printer selected yet. Orders are saved and print tickets wait until a printer is configured."});
  try {
    const printer=new ThermalPrinter({type:PrinterTypes.EPSON,interface:printerInterface});
    res.json({configured:true,connected:await printer.isPrinterConnected(),type:process.env.PRINTER_TYPE||"network",interface:printerInterface});
  } catch(err){res.json({configured:true,connected:false,error:err.message});}
});
app.get("/api/printer/jobs", requireRole("manager","printer"), async(req,res)=>res.json(await col("printJobs").find({}).sort({createdAt:-1}).limit(100).toArray()));
app.post("/api/printer/test", requireRole("manager","printer"), async(req,res)=>{
  try {
    const printerInterface=String(process.env.PRINTER_INTERFACE||"").trim();
    if(String(process.env.PRINTER_ENABLED||"false").toLowerCase()!=="true" || !printerInterface) return res.status(409).json({error:"Printer is not configured yet. Set PRINTER_ENABLED=true and PRINTER_INTERFACE in .env after connecting your printer."});
    const printer=new ThermalPrinter({type:PrinterTypes.EPSON,interface:printerInterface});
    if(!await printer.isPrinterConnected()) return res.status(503).json({error:"Printer is not connected."});
    printer.alignCenter(); printer.println(process.env.RESTAURANT_NAME||"DIGITAL RESTAURANT"); printer.println("PRINTER TEST"); printer.println(new Date().toLocaleString()); printer.cut(); await printer.execute();
    res.json({success:true});
  } catch(err){res.status(500).json({error:err.message});}
});
app.post("/api/printer/reprint/:id", requireRole("manager","printer"), async(req,res)=>{
  if(!ObjectId.isValid(req.params.id)) return res.status(400).json({error:"Invalid order."});
  const order=await col("orders").findOne({_id:new ObjectId(req.params.id)});
  if(!order) return res.status(404).json({error:"Order not found."});
  const result=await printTicket(order,{reprint:true});
  res.status(result.success?200:result.waiting?202:503).json(result);
});

app.get("/login", (req,res)=>res.sendFile(require("path").join(__dirname,"public","login.html")));
app.get("/dashboard", (req,res)=>res.sendFile(require("path").join(__dirname,"public","dashboard.html")));
app.get("*", (req,res)=>res.sendFile(require("path").join(__dirname,"public","index.html")));

async function start(){
  if(!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI in .env before starting.");
  await client.connect(); db=client.db(process.env.DB_NAME||"digital_menu");
  await Promise.all([
    col("users").createIndex({email:1},{unique:true}),
    col("orders").createIndex({createdAt:-1}),
    col("menuItems").createIndex({active:1,category:1}),
    col("tables").createIndex({code:1},{unique:true})
  ]);
  if(!await col("users").findOne({role:"manager"})){
    await col("users").insertOne({name:"Administrator",email:"admin@digital.local",passwordHash:await bcrypt.hash("ChangeMe123!",12),role:"manager",active:true,createdAt:new Date()});
    console.log("Initial manager: admin@digital.local / ChangeMe123! — change this password immediately.");
  }
  if(await col("menuItems").countDocuments()===0){
    await col("menuItems").insertMany([
      {name:"Classic Beef Burger",description:"Grilled beef, lettuce, tomato and house sauce.",category:"Main",price:8500,active:true},
      {name:"Margherita Pizza",description:"Tomato, mozzarella and fresh basil.",category:"Main",price:11000,active:true},
      {name:"Fresh Passion Juice",description:"Freshly blended passion fruit.",category:"Drinks",price:3000,active:true}
    ]);
  }
  server.listen(PORT,()=>console.log("Digital Menu running on port "+PORT));
}
start().catch(err=>{console.error(err);process.exit(1);});
