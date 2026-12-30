# Digital — Restaurant QR Menu & Ordering System

A full-stack restaurant system built with HTML, CSS, JavaScript, Node.js, Express, Socket.IO and MongoDB Atlas.

## Features

- Public mobile-first menu accessed using a table-specific QR code.
- Customer cart, special instructions and order tracking.
- Manager dashboard for menu, staff, tables, sales and restaurant settings.
- Chef kitchen display with live incoming orders and preparation states.
- Waiter dashboard for table orders, serving and payment status.
- Printer dashboard with connection status, print queue, history, test print and reprint.
- Server-side kitchen ticket printing for compatible ESC/POS printers.
- Orders are stored even when no printer has been purchased or configured; print jobs remain marked as waiting.
- Role-based staff access: manager, chef, waiter and printer.
- MongoDB-backed sessions and data.

## Requirements

- Node.js 20+
- MongoDB Atlas cluster and database user
- Optional ESC/POS-compatible thermal receipt printer

## Setup

1. Clone this repository.
2. Run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `MONGODB_URI`, `SESSION_SECRET` and `PUBLIC_BASE_URL`.
5. In MongoDB Atlas, allow your server's IP address and create a database user with read/write access.
6. Run `npm run dev` for development or `npm start` for production.
7. Open `http://localhost:3000`.

On first startup, the application creates a default manager account if no manager exists:
- Email: `admin@digital.local`
- Password: `ChangeMe123!`

**Immediately sign in and change this password.** Do not expose the default credentials on a public deployment.

## Printer recommendation and setup

You do not need to buy or configure a printer to run the rest of the application. Keep these defaults in `.env`:

```env
PRINTER_ENABLED=false
PRINTER_TYPE=network
PRINTER_INTERFACE=
PRINTER_WIDTH=48
```

For a restaurant kitchen, a practical default choice is an **80mm ESC/POS-compatible Ethernet/LAN thermal receipt printer**, ideally with an automatic cutter. Check that the exact model supports ESC/POS commands and network printing before purchase. Prefer Ethernet over Bluetooth for a stationary shared kitchen printer. A printer's advertised USB or Bluetooth support does not automatically mean it can be reached by this server; interface and driver support depend on the model and operating system.

After the printer is installed on the same local network as the Node.js server:

1. Give the printer a reserved/static LAN IP address (for example, `192.168.1.50`).
2. Confirm the printer's network printing port and ESC/POS compatibility in its manual (9100 is common, but not universal).
3. Update `.env`:

```env
PRINTER_ENABLED=true
PRINTER_TYPE=network
PRINTER_INTERFACE=tcp://192.168.1.50:9100
PRINTER_WIDTH=48
```

4. Restart the Node.js server.
5. Sign in as a manager or printer user, open Printer dashboard, and use **Test print** before restaurant service.

When printing is disabled or the printer is unreachable, customer orders are still saved and sent to the chef dashboard. A print job is marked waiting or failed and can be retried from the printer dashboard after the printer is configured. A failed network print can be ambiguous if the printer received the ticket but the connection dropped before acknowledgement; check the physical printer before retrying to avoid duplicate tickets.

The Node server sends print commands to the restaurant printer. A customer's browser or phone is not expected to print anything. Keep the server online and the printer reachable for automatic printing.

## Security and production checklist

- Replace the default manager password and use a strong unique `SESSION_SECRET`.
- Use HTTPS in production.
- Configure Atlas network access narrowly; do not commit `.env`.
- Create individual staff accounts and assign least-privilege roles.
- Back up MongoDB and monitor server/printer availability.
- Test the actual printer model, paper width, language/font support and cutter before service.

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

This is a starter implementation. Payment-provider integration, tax compliance, fiscal receipt certification, password-change flow, full production security hardening and deployment settings must be completed for the country and business where it will operate.
