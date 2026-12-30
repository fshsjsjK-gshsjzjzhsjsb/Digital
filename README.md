# Digital — Restaurant QR Menu & Ordering System

A full-stack restaurant system built with HTML, CSS, JavaScript, Node.js, Express, Socket.IO and MongoDB Atlas.

## Features

- Public mobile-first menu accessed using a table-specific QR code.
- Customer cart, special instructions and order tracking.
- Manager dashboard for menu, staff, tables, sales and restaurant settings.
- Chef kitchen display with live incoming orders and preparation states.
- Waiter dashboard for table orders, serving and payment status.
- Printer dashboard with connection status, print queue, history, test print and reprint.
- Automatic kitchen-ticket printing when a customer submits an order.
- Role-based staff access: manager, chef, waiter and printer.
- MongoDB-backed sessions and data.

## Requirements

- Node.js 20+
- MongoDB Atlas cluster and database user
- Optional ESC/POS-compatible receipt printer connected to the same machine/network as the Node server

## Setup

1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `MONGODB_URI`, `SESSION_SECRET`, `PUBLIC_BASE_URL` and printer settings.
5. In MongoDB Atlas, allow your server's IP address and create a database user with read/write access.
6. Run `npm run dev` for development or `npm start` for production.
7. Open `http://localhost:3000`.

On first startup, the application creates a default manager account if no manager exists:
- Email: `admin@digital.local`
- Password: `ChangeMe123!`

**Immediately sign in and change this password.** Do not expose the default credentials on a public deployment.

## Printer setup

The Node server must be running on the same computer as a USB printer, or on the same LAN as a network ESC/POS printer. Set `PRINTER_TYPE=network` and `PRINTER_INTERFACE=tcp://PRINTER_IP:9100` for a typical network printer. USB interface values vary by OS and driver; consult the printer manufacturer's documentation. The printer dashboard can send a test ticket and show print-job results.

A web browser cannot silently print to arbitrary customer devices. This design prints from the restaurant's server-side printer connection, not from the customer's phone. Keep the server online and the printer reachable for automatic printing.

## Security and production checklist

- Replace the default manager password and use a strong unique `SESSION_SECRET`.
- Use HTTPS in production.
- Configure Atlas network access narrowly; do not commit `.env`.
- Create individual staff accounts and assign least-privilege roles.
- Back up MongoDB and monitor server/printer availability.
- Configure your printer model and test paper width/cut support before service.

## Main routes

- `/` — customer menu (use `/?table=TABLE_CODE`)
- `/login` — staff login
- `/dashboard` — role-aware staff dashboard
- `/api/public/menu/:restaurantSlug` — public menu
- `/api/public/orders` — customer order submission
- `/api/orders` — staff order operations
- `/api/manager/*` — manager operations
- `/api/printer/*` — printer operations

## Important

This is a starter implementation. Payment-provider integration, tax compliance, fiscal receipt certification and production deployment settings must be configured for the country and business where it will operate.
