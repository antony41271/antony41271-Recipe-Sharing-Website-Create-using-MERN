var express = require('express');
var router = express.Router();

const Admin = require('../models/admin');
const User = require('../models/user-model');
const Recipe = require('../models/recipe-table');

// ================== Middleware to protect admin routes ==================
function isAuthenticated(req, res, next) {
  if (req.session && req.session.isAdminLoggedIn) {
    return next();
  } else {
    return res.redirect('/'); // redirect to login if not authenticated
  }
}

// ================== Admin login page ==================
router.get('/', function (req, res) {
  res.render('login', { error: null });
});

// ================== Admin login handler ==================
router.post('/login', async function (req, res) {
  const { email, password } = req.body;

  try {
    const admin = await Admin.findOne({ email });
    if (admin && (await admin.validatePassword(password))) {
      req.session.isAdminLoggedIn = true;
      return res.redirect('/home');
    } else {
      return res.render('login', { error: 'Invalid email or password' });
    }
  } catch (err) {
    console.error(err);
    return res.render('login', { error: 'An error occurred' });
  }
});

// ================== Admin logout ==================
router.get('/logout', function (req, res) {
  req.session.destroy(err => {
    if (err) {
      return res.redirect('/home');
    }
    res.clearCookie('connect.sid');
    res.redirect('/');
  });
});

// ================== Home page (recipe list) ==================
router.get('/home', isAuthenticated, async (req, res) => {
  try {
    const search = req.query.search || '';
    const filter = {};

    // Your Recipe schema uses "recipeName" and "creatorName"
    if (search) {
      filter.recipeName = { $regex: search, $options: 'i' }; // search by recipe name
      // or instead: filter.creatorName = { $regex: search, $options: 'i' };
    }

    const recipes = await Recipe.find(filter)
      // Your schema uses creatorId (ref: 'User'), so populate that:
      .populate('creatorId', 'Username email')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    res.render('home-page', { recipes, search });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// ================== Recipe detail page ==================
router.get('/detail/:id', isAuthenticated, async function (req, res) {
  try {
    const recipe = await Recipe.findById(req.params.id)
      .populate('creatorId', 'Username email');

    if (!recipe) {
      return res.status(404).send('Recipe not found');
    }

    // ✅ increment the views
    recipe.views = (recipe.views || 0) + 1;
    await recipe.save();   // ✅ MUST SAVE

    res.render('detail-page', { recipe });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});


// ================== User list with pagination/search ==================
router.get('/userlist', isAuthenticated, async (req, res) => {
  try {
    const perPage = 10;
    const page = parseInt(req.query.page, 10) || 1;
    const search = req.query.search || '';

    const filter = {};
    if (search) {
      // Your User model uses "Username"
      filter.Username = { $regex: search, $options: 'i' };
    }

    const totalUsers = await User.countDocuments(filter);
    const totalPages = Math.ceil(totalUsers / perPage);

    const users = await User.find(filter)
      .skip((page - 1) * perPage)
      .limit(perPage)
      .lean();

    // Add recipe count for each user based on creatorId
    for (const user of users) {
      user.recipeCount = await Recipe.countDocuments({ creatorId: user._id });
    }

    res.render('listing-page', {
      users,
      currentPage: page,
      totalPages,
      search,
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// ================== Block user ==================
router.get('/block/:id', isAuthenticated, async (req, res) => {
  try {
    // User schema field is "isblock"
    await User.findByIdAndUpdate(req.params.id, { isblock: true });
    res.redirect('/userlist'); // route name you defined above
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// ================== Unblock user ==================
router.get('/unblock/:id', isAuthenticated, async (req, res) => {
  try {
    // User schema field is "isblock"
    await User.findByIdAndUpdate(req.params.id, { isblock: false });
    res.redirect('/userlist');
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

// ================== View recipes by user ==================
router.get('/userrecipe/:id', isAuthenticated, async (req, res) => {
  try {
    // Recipe schema uses creatorId, not author
    const recipes = await Recipe.find({ creatorId: req.params.id }).lean();
    res.render('user-create-page', { recipes });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});

router.get('/mostviewed', isAuthenticated, async (req, res) => {
  try {
    const recipes = await Recipe.find()
      .sort({ views: -1 })              // ✅ highest first
      .limit(10)
      .populate('creatorId', 'Username') // optional for showing creator
      .lean();

    res.render('most-view-page', { recipes });
  } catch (err) {
    console.error(err);
    res.status(500).send('Server error');
  }
});


module.exports = router;
