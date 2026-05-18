// middleware/adminAuth.js

// Protect admin (EJS) routes
function adminAuth(req, res, next) {
  // we store login state in req.session.isAdminLoggedIn (see routes/index.js)
  if (req.session && req.session.isAdminLoggedIn) {
    return next();
  }
  // not logged in -> go to login page
  return res.redirect('/');
}

module.exports = adminAuth;
