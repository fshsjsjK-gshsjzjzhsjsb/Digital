const money=n=>new Intl.NumberFormat("en",{maximumFractionDigits:0}).format(n)+" RWF";
const tableCode=new URLSearchParams(location.search).get("table")||"";
document.getElementById("table-label").textContent=tableCode?"TABLE "+tableCode.toUpperCase():"TAKEAWAY";
let menu=[],cart=[],category="All";
async function loadMenu(){
 const r=await fetch("/api/public/menu/digital-restaurant"); const data=await r.json(); menu=data.menu||[];
 document.querySelector(".brand").innerHTML=(data.restaurant.name||"DIGITAL")+"<span> MENU</span>";
 const cats=["All",...new Set(menu.map(x=>x.category||"Other"))];
 document.getElementById("categories").innerHTML=cats.map(c=>'<button class="chip '+(c===category?'active':'')+'" onclick="setCategory('+JSON.stringify(c)+')">'+c+'</button>').join("");
 renderMenu();
}
function setCategory(c){category=c;loadMenu();}
function renderMenu(){
 const items=menu.filter(x=>category==="All"||x.category===category);
 document.getElementById("menu").innerHTML=items.map(x=>'<article class="food-card"><div class="food-image">'+(x.imageUrl?'<img src="'+escapeHtml(x.imageUrl)+'" alt="">':'<span>✦</span>')+'</div><div class="food-info"><small>'+escapeHtml(x.category||"Menu")+'</small><h3>'+escapeHtml(x.name)+'</h3><p>'+escapeHtml(x.description||"Freshly prepared for you.")+'</p><div class="food-bottom"><strong>'+money(x.price)+'</strong><button class="add-btn" onclick="addItem(\''+x._id+'\')">Add +</button></div></div></article>').join("")||'<p class="muted">Our menu is being updated. Please check again soon.</p>';
}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function addItem(id){const x=menu.find(m=>m._id===id);if(!x)return;const found=cart.find(c=>c.id===id);found?found.quantity++:cart.push({id,name:x.name,price:x.price,quantity:1,notes:""});updateCart();}
function updateCart(){document.getElementById("cart-count").textContent=cart.reduce((s,x)=>s+x.quantity,0);document.getElementById("cart-total").textContent=money(cart.reduce((s,x)=>s+x.price*x.quantity,0));document.getElementById("cart-items").innerHTML=cart.map(x=>'<div class="cart-line"><div><b>'+escapeHtml(x.name)+'</b><small>'+money(x.price)+'</small></div><div><button onclick="changeQty(\''+x.id+'\',-1)">−</button> '+x.quantity+' <button onclick="changeQty(\''+x.id+'\',1)">+</button></div></div>').join("");}
function changeQty(id,n){const x=cart.find(c=>c.id===id);if(!x)return;x.quantity+=n;if(x.quantity<1)cart=cart.filter(c=>c.id!==id);updateCart();}
function openCart(){document.getElementById("cart-modal").classList.remove("hidden");updateCart();}
function closeCart(){document.getElementById("cart-modal").classList.add("hidden");}
async function placeOrder(){
 if(!cart.length)return;const msg=document.getElementById("cart-message");msg.textContent="Sending your order…";
 const r=await fetch("/api/public/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({tableCode,customerName:document.getElementById("customer-name").value,notes:document.getElementById("order-notes").value,items:cart.map(x=>({id:x.id,quantity:x.quantity}))})});
 const data=await r.json();if(!r.ok){msg.textContent=data.error||"Could not submit order.";return;}
 cart=[];updateCart();msg.innerHTML="Thank you! Your order <b>"+escapeHtml(data.order.orderNumber)+"</b> has been received. Status: "+escapeHtml(data.order.status)+".";
 if(data.printing&&!data.printing.success)msg.textContent+=" Kitchen printer alert: "+data.printing.error;
}
loadMenu();