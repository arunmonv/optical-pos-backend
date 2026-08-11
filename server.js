const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const bodyParser = require('body-parser');

const app = express();
const PORT = 5000;

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));;
app.use(bodyParser.json());

const db = new sqlite3.Database('./optical_store.db', (err) => {
    if (err) console.error('Database connection error:', err.message);
    else console.log('Connected to SQLite Database (optical_store.db)');
});

db.serialize(() => {
    // Core Tables
    db.run(`CREATE TABLE IF NOT EXISTS customers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, email TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    db.run(`CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)`);
    db.run(`CREATE TABLE IF NOT EXISTS brands (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL)`);
    db.run(`CREATE TABLE IF NOT EXISTS prescriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, is_zero_power INTEGER DEFAULT 0, od_sph REAL DEFAULT 0, od_cyl REAL DEFAULT 0, od_axis INTEGER DEFAULT 0, od_add REAL DEFAULT 0, os_sph REAL DEFAULT 0, os_cyl REAL DEFAULT 0, os_axis INTEGER DEFAULT 0, os_add REAL DEFAULT 0, pd REAL DEFAULT 63, FOREIGN KEY (customer_id) REFERENCES customers (id))`);
    db.run(`CREATE TABLE IF NOT EXISTS inventory (id INTEGER PRIMARY KEY AUTOINCREMENT, item_name TEXT NOT NULL, category TEXT NOT NULL, brand TEXT, model_number TEXT, price REAL NOT NULL, stock_quantity INTEGER DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);
    db.run(`CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY AUTOINCREMENT, customer_id INTEGER NOT NULL, prescription_id INTEGER, item_type TEXT DEFAULT 'Prescription Glasses', frame_item_id INTEGER, lens_item_id INTEGER, frame_brand TEXT, lens_type TEXT, total_amount REAL NOT NULL, advance_paid REAL DEFAULT 0, balance_due REAL DEFAULT 0, status TEXT DEFAULT 'Pending (In Lab)', created_at DATETIME DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (customer_id) REFERENCES customers (id), FOREIGN KEY (prescription_id) REFERENCES prescriptions (id))`);
    db.run(`CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, category TEXT NOT NULL, amount REAL NOT NULL, expense_date DATE DEFAULT (DATE('now')), created_at DATETIME DEFAULT CURRENT_TIMESTAMP)`);

    // Seed Defaults
    db.get(`SELECT COUNT(*) as count FROM categories`, (err, row) => {
        if (row && row.count === 0) {
            ['Cooling Glasses', 'Computer Glasses', 'Optical Frame', 'Lens', 'Accessories'].forEach(cat => {
                db.run(`INSERT INTO categories (name) VALUES (?)`, [cat]);
            });
        }
    });

    db.get(`SELECT COUNT(*) as count FROM brands`, (err, row) => {
        if (row && row.count === 0) {
            ['Ray-Ban', 'Oakley', 'Fastrack', 'Titan', 'Essilor', 'Zeiss'].forEach(b => {
                db.run(`INSERT INTO brands (name) VALUES (?)`, [b]);
            });
        }
    });
});

// CATEGORIES & BRANDS APIs
app.get('/api/categories', (req, res) => {
    db.all(`SELECT * FROM categories ORDER BY name ASC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/categories', (req, res) => {
    db.run(`INSERT INTO categories (name) VALUES (?)`, [req.body.name], function (err) {
        if (err) return res.status(500).json({ error: 'Exists' });
        res.json({ success: true, id: this.lastID });
    });
});

app.get('/api/brands', (req, res) => {
    db.all(`SELECT * FROM brands ORDER BY name ASC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/brands', (req, res) => {
    db.run(`INSERT INTO brands (name) VALUES (?)`, [req.body.name], function (err) {
        if (err) return res.status(500).json({ error: 'Exists' });
        res.json({ success: true, id: this.lastID });
    });
});

// CUSTOMERS APIs (Get, Add, Edit, Delete)
app.get('/api/customers', (req, res) => {
    db.all(`SELECT * FROM customers ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/customers', (req, res) => {
    const { name, phone, email } = req.body;
    db.run(`INSERT INTO customers (name, phone, email) VALUES (?, ?, ?)`, [name, phone, email], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, customerId: this.lastID });
    });
});

app.put('/api/customers/:id', (req, res) => {
    const { name, phone, email } = req.body;
    db.run(`UPDATE customers SET name = ?, phone = ?, email = ? WHERE id = ?`, [name, phone, email, req.params.id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, message: 'Customer updated' });
    });
});

app.delete('/api/customers/:id', (req, res) => {
    const customerId = req.params.id;
    db.run(`DELETE FROM customers WHERE id = ?`, [customerId], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, message: 'Customer deleted' });
    });
});

// GET CUSTOMER TRANSACTIONS / ORDERS
app.get('/api/customers/:id/orders', (req, res) => {
    const query = `
        SELECT orders.id as order_id, orders.item_type, orders.frame_brand, orders.lens_type, 
               orders.total_amount, orders.advance_paid, orders.balance_due, 
               orders.status, orders.created_at
        FROM orders
        WHERE orders.customer_id = ?
        ORDER BY orders.id DESC
    `;
    db.all(query, [req.params.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// ORDERS APIs
app.post('/api/orders', (req, res) => {
    const { customer, rx, billing, itemType, frameItemId, lensItemId } = req.body;

    const insertCustomerQuery = `INSERT INTO customers (name, phone, email) VALUES (?, ?, ?) ON CONFLICT(phone) DO UPDATE SET name=excluded.name, email=excluded.email`;

    db.run(insertCustomerQuery, [customer.name, customer.phone, customer.email], function (err) {
        if (err) return res.status(500).json({ error: err.message });

        db.get(`SELECT id FROM customers WHERE phone = ?`, [customer.phone], (err, custRow) => {
            if (err || !custRow) return res.status(500).json({ error: 'Customer lookup failed' });
            const customerId = custRow.id;

            const insertRxQuery = `INSERT INTO prescriptions (customer_id, is_zero_power, od_sph, od_cyl, od_axis, od_add, os_sph, os_cyl, os_axis, os_add, pd) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

            db.run(insertRxQuery, [
                customerId, rx.isZeroPower ? 1 : 0,
                rx.od_sph, rx.od_cyl, rx.od_axis, rx.od_add,
                rx.os_sph, rx.os_cyl, rx.os_axis, rx.os_add, rx.pd
            ], function (err) {
                if (err) return res.status(500).json({ error: err.message });
                const rxId = this.lastID;

                const total = (parseFloat(billing.framePrice) || 0) + (parseFloat(billing.lensPrice) || 0);
                const advance = parseFloat(billing.advance) || 0;
                const balance = total - advance;

                const insertOrderQuery = `INSERT INTO orders (customer_id, prescription_id, item_type, frame_item_id, lens_item_id, frame_brand, lens_type, total_amount, advance_paid, balance_due) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

                db.run(insertOrderQuery, [
                    customerId, rxId, itemType || 'Prescription Glasses', 
                    frameItemId || null, lensItemId || null, billing.frameBrand || '', billing.lensType || '',
                    total, advance, balance
                ], function (err) {
                    if (err) return res.status(500).json({ error: err.message });
                    const orderId = this.lastID;

                    if (frameItemId) db.run(`UPDATE inventory SET stock_quantity = stock_quantity - 1 WHERE id = ? AND stock_quantity > 0`, [frameItemId]);
                    if (lensItemId) db.run(`UPDATE inventory SET stock_quantity = stock_quantity - 1 WHERE id = ? AND stock_quantity > 0`, [lensItemId]);

                    res.json({ success: true, orderId: orderId, message: 'Order saved!' });
                });
            });
        });
    });
});

app.get('/api/orders', (req, res) => {
    const query = `
        SELECT orders.id as order_id, orders.item_type, orders.frame_brand, orders.lens_type, 
               orders.total_amount, orders.advance_paid, orders.balance_due, 
               orders.status, orders.created_at, customers.name as customer_name, customers.phone
        FROM orders
        JOIN customers ON orders.customer_id = customers.id
        ORDER BY orders.id DESC
    `;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.patch('/api/orders/:id/status', (req, res) => {
    db.run(`UPDATE orders SET status = ? WHERE id = ?`, [req.body.status, req.params.id], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, message: 'Status updated' });
    });
});

// INVENTORY APIs
app.get('/api/inventory', (req, res) => {
    db.all(`SELECT * FROM inventory ORDER BY id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/inventory', (req, res) => {
    const { item_name, category, brand, model_number, price, stock_quantity } = req.body;
    const sql = `INSERT INTO inventory (item_name, category, brand, model_number, price, stock_quantity) VALUES (?, ?, ?, ?, ?, ?)`;
    db.run(sql, [item_name, category, brand, model_number, price, stock_quantity], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, itemId: this.lastID });
    });
});

// EXPENSES & FINANCIAL REPORTS APIs
app.get('/api/expenses', (req, res) => {
    db.all(`SELECT * FROM expenses ORDER BY expense_date DESC, id DESC`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/expenses', (req, res) => {
    const { title, category, amount, expense_date } = req.body;
    if (!title || !amount) return res.status(400).json({ error: 'Title and Amount required' });

    const sql = `INSERT INTO expenses (title, category, amount, expense_date) VALUES (?, ?, ?, ?)`;
    db.run(sql, [title, category || 'General', amount, expense_date || new Date().toISOString().split('T')[0]], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, expenseId: this.lastID });
    });
});

app.get('/api/financials', (req, res) => {
    const { startDate, endDate } = req.query;

    let incomeQuery = `SELECT SUM(total_amount) as total_income, SUM(advance_paid) as total_collected FROM orders`;
    let expenseQuery = `SELECT SUM(amount) as total_expenses FROM expenses`;
    let params = [];

    if (startDate && endDate) {
        incomeQuery += ` WHERE DATE(created_at) BETWEEN DATE(?) AND DATE(?)`;
        expenseQuery += ` WHERE DATE(expense_date) BETWEEN DATE(?) AND DATE(?)`;
        params = [startDate, endDate];
    }

    db.get(incomeQuery, params, (err, incomeRow) => {
        if (err) return res.status(500).json({ error: err.message });

        db.get(expenseQuery, params, (err, expenseRow) => {
            if (err) return res.status(500).json({ error: err.message });

            const totalIncome = incomeRow?.total_income || 0;
            const totalCollected = incomeRow?.total_collected || 0;
            const totalExpenses = expenseRow?.total_expenses || 0;
            const netProfit = totalIncome - totalExpenses;

            res.json({
                totalIncome,
                totalCollected,
                totalExpenses,
                netProfit
            });
        });
    });
});

app.listen(PORT, () => console.log(`Backend running on http://localhost:5000`));