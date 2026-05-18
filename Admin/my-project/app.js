// app.js
var createError = require('http-errors');
var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var logger = require('morgan');
var fs = require('fs');
var session = require('express-session');
var cors = require('cors');
var crypto = require('crypto');

var indexRouter = require('./routes/index');   // Admin + EJS routes
var apiRouter = require('./routes/api');       // React/REST API routes

const db = require('./database/db');
const Admin = require('./models/admin');

var app = express();

// ========== Ensure uploads folder exists ==========
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// ========== CORS (for React frontend using /api) ==========
app.use(cors({
  origin: 'http://localhost:3000', 
  credentials: true,
}));

// ========== View engine setup ==========
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// ========== Common middlewares ==========
app.use(logger('dev'));

// Increase body size limit so base64 images can be sent (~10MB)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: false, limit: "10mb" }));

app.use(cookieParser());

// ========== Session middleware (for admin auth on EJS pages) ==========
app.use(session({
  secret: process.env.SESSION_SECRET || 'your-secret-key', // TODO: move to env
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: false,      // set true when using HTTPS
    httpOnly: true,
    sameSite: 'lax'
  }
}));

// ========== Static files ==========
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));  // serve uploaded images

// ========== Routes ==========
app.use('/', indexRouter);      // Admin panel (EJS)
app.use('/api', apiRouter);     // JSON API for React app

// catch 404 and forward to error handler
app.use(function (req, res, next) {
  next(createError(404));
});

// error handler
app.use(function (err, req, res, next) {
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  res.status(err.status || 500);
  res.render('error');
});

// ========== MongoDB connection events ==========
db.on('error', console.error.bind(console, 'MongoDB connection error:'));

db.once('open', async () => {
  console.log('Connected to MongoDB');

  try {
    const existingAdmin = await Admin.findOne({ email: 'admin@example.com' });

    if (!existingAdmin) {
      const admin = new Admin({ email: 'admin@example.com' });
      await admin.setPassword('12345678'); // hashes password via model method
      await admin.save();
      console.log('Default admin created: admin@example.com / 12345678');
    } else {
      console.log('Admin user already exists');
    }
  } catch (err) {
    console.error('Error creating default admin:', err);
  }
});


module.exports = app;
