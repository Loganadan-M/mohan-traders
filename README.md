# 🏪 Mohana Traders - Shop & Inventory Management System

A fast, lightweight, and zero-cost Single-Page Web Application designed specifically for **Mohana Traders** to manage wholesale beverage & FMCG distribution across delivery routes.

- 🌐 **Live GitHub Pages URL**: [https://loganadan-m.github.io/mohan-traders/](https://loganadan-m.github.io/mohan-traders/)
- 📊 **Connected Google Spreadsheet**: [Mohana Traders Master Sheet](https://docs.google.com/spreadsheets/d/1u9BbW_vLrfQjLHIAyip1OVaI9PT7qIim5NB2po3pXq0/edit)
- 💰 **Hosting & Database Cost**: **$0.00 / ₹0.00 (100% Free Forever)** via GitHub Pages & Google Sheets.

---

## 🌟 Key Features

1. **Route POS & Quick Delivery Billing**:
   - Designed for field delivery agents and vans.
   - Filter customer shops by Route (**Tollgate**, **Samayapuram**, **Manachanallur**).
   - Fast customer shop lookup with real-time **Previous Due Balance** display.
   - Tap-to-add product catalog with automatic line total calculation (`Qty × Rate`).
   - Payment modes: Cash, UPI, Credit.
   - **1-Click WhatsApp Bill**: Generates a pre-formatted itemized bill message sent directly to the customer's WhatsApp.
   - **Thermal Invoice Printing**: Formatted print layout for Bluetooth thermal receipts (58mm/80mm) or standard printers.

2. **Daily Van Load Sheet ("DAILY TAKEN")**:
   - Morning vehicle loading: Enter `Taken` quantities.
   - Live route tracking: Computes total items dispatched in real-time.
   - Evening closing: Automatically reconciles `Return = Taken - Sold` and validates sales revenue.

3. **Pre-Loaded Master Data**:
   - **212 Customer Shops** across Tollgate (109), Samayapuram (85), and Manachanallur (18).
   - **52 Products** across Tea, Coffee, Health Drinks (Horlicks, Boost), Milk Drinks, and provisions.
   - Initial stock counts and wholesale pricing.

4. **Product & Pricing Catalog**:
   - Filter by categories: *Tea, Health Drink, Milk Drink, Coffee, Other*.
   - Add new products or quickly update wholesale rates.

5. **Customer Shops Directory & Ledger**:
   - Complete directory of 212 tea stalls, bakeries, and shops.
   - Outstanding ledger dues tracking.
   - Record standalone payments against old debt without creating new orders.

6. **Offline-First & Local Storage**:
   - All transactions and changes are instantly saved to browser `localStorage`.
   - Never lose data on field routes even without cellular internet.
   - Export full JSON backup or CSV reports with one click.

---

## 🚀 How to Run the App

### Option 1: Live via GitHub Pages
Visit: **[https://loganadan-m.github.io/mohan-traders/](https://loganadan-m.github.io/mohan-traders/)**

### Option 2: Run Locally (Zero Setup)
Simply double-click `index.html` in your file explorer to open it in Chrome, Edge, Safari, or Firefox! No Node.js or web server required.

---

## 🔗 Connecting Your Google Sheet as the Database

To enable automated two-way synchronization between your web dashboard and your Google Sheet:

1. Open your [Google Sheet](https://docs.google.com/spreadsheets/d/1u9BbW_vLrfQjLHIAyip1OVaI9PT7qIim5NB2po3pXq0/edit).
2. Click **Extensions > Apps Script** in the top menu.
3. Delete any default code in the editor, and paste the entire contents of [`google-apps-script/Code.gs`](./google-apps-script/Code.gs).
4. Click **Save** (Ctrl + S).
5. Click **Deploy > New deployment** in the top right.
6. Click the gear icon next to "Select type" and choose **Web app**.
   - **Description**: `Mohana Traders API`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone` *(Crucial so the dashboard can communicate with the sheet)*
7. Click **Deploy**, authorize permissions when prompted, and copy the **Web app URL** (ends in `/exec`).
8. In the Mohana Traders Dashboard, go to **Google Sheet (Settings)**, paste the URL, and click **Save & Test Connection**!

---

## 📁 Repository Structure

```
mohan-traders/
├── index.html                   # Single-Page Web Dashboard (Desktop & Mobile UI)
├── app.js                       # Application bootstrap, router & global event wiring
├── src/
│   ├── core.js                  # Shared state, currency/date/shopKey utilities & localStorage persistence
│   ├── sync.js                  # Offline queue, differential/delta sync engine & Google Sheet reconciler
│   ├── overview.js              # Dashboard metrics, route cards & Daily/Recent Bills views
│   ├── inventory.js             # Daily Vehicle Load (Daily Goods), Products & 11-col Sales Log
│   ├── pos.js                   # Route POS checkout, duplicate-shop ID selector & receipts
│   ├── customers.js             # Customer Shops directory, ledgers, due collections & Suppliers
│   └── settings.js              # Web App settings, backup/restore & CSV exports
├── seedData.js                  # Preloaded data (212 shops, 52 products from sheet)
├── style.css                    # Custom styles, responsive stacked tables, thermal receipt CSS
├── google-apps-script/
│   └── Code.gs                  # Google Apps Script Web App (v8) for 2-way sheet sync
├── tests/
│   ├── check-syntax.js          # Syntax & module load-order validator
│   ├── regression.test.js       # 37 Backend (Code.gs v8) + Frontend + QA regression tests
│   ├── e2e_chromium.test.js     # Full Chromium CDP Desktop & Mobile (360px/375px) E2E suite
│   ├── live_smoke.test.js       # Read-only health check against live GitHub Pages & Apps Script
│   └── helpers/                 # Shared Mock Sheet/GAS & Chromium CDP harnesses
├── package.json                 # Zero-dependency Node test scripts (`npm test`, `npm run test:e2e`)
├── .github/
│   └── workflows/
│       ├── ci.yml               # Automated QA & Chromium E2E test workflow
│       └── deploy.yml           # Automated GitHub Pages CI/CD workflow
└── README.md                    # Project documentation
```

---

## 🧪 Automated QA & Regression Tests

Requires **Node.js >= 18** (zero npm installs required):

```bash
# 1. Syntax check + 37 Backend (Code.gs) & Frontend Regression Tests
npm test

# 2. Full Headless Chromium Desktop + 360px/375px Mobile E2E Suite
npm run test:e2e

# 3. Run all automated suites together
npm run test:all

# 4. Read-only health check against live GitHub Pages & Apps Script
npm run test:live
```

---

## 🛠️ Technology Stack
- **Frontend**: HTML5, Vanilla JavaScript (ES6+), CSS3
- **Styling**: Tailwind CSS (CDN), Custom Responsive Table & Thermal Print CSS
- **Icons**: Lucide Icons
- **Database**: Google Sheets (via Google Apps Script Web App)
- **Local Storage**: HTML5 LocalStorage (Offline-First)
- **Hosting**: GitHub Pages (Automated GitHub Actions)
