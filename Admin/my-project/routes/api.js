// routes/api.js
const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const multer = require("multer");

const User = require("../models/user-model");
const Recipe = require("../models/recipe-table"); // your recipe model

// ========== CONFIG / CONSTANTS ==========
const UPLOADS_DIR = path.join(__dirname, "..", "uploads");
// Allow up to 10 MB for images (used by multer AND base64)
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

// JWT secret (use env in production)
const generateSecretKey = () => crypto.randomBytes(32).toString("hex");
const JWT_SECRET = process.env.JWT_SECRET || generateSecretKey();
console.log("JWT_SECRET:", JWT_SECRET);

// Ensure uploads directory exists
function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}
ensureUploadsDir();

// ========== MULTER (file uploads) ==========
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const safeName = file.originalname.replace(/\s+/g, "_");
    cb(
      null,
      `${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safeName}`
    );
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_BYTES }, // NOW MAX_IMAGE_BYTES exists
  fileFilter: (req, file, cb) => {
    const allowed = ["image/png", "image/jpeg", "image/jpg"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Only PNG/JPEG images are allowed"));
    }
    cb(null, true);
  },
});

// ========== HELPERS ==========
function normalizeListField(field) {
  if (Array.isArray(field))
    return field.map((s) => String(s).trim()).filter(Boolean);
  if (typeof field === "string") {
    // try JSON parse first (frontend may send JSON strings)
    try {
      const parsed = JSON.parse(field);
      if (Array.isArray(parsed))
        return parsed.map((s) => String(s).trim()).filter(Boolean);
    } catch (e) {
      // fallthrough to newline/csv parsing
    }
    // newline separated
    const byNewline = field
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (byNewline.length) return byNewline;
    // comma separated fallback
    return field
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}




// ========== BASE64 IMAGE HELPER ==========
function saveBase64Image(dataUrl) {
  if (typeof dataUrl !== "string") {
    throw new Error("Invalid image data");
  }

  // data:image/jpeg;base64,AAAA...
  const parts = dataUrl.split(",");
  if (parts.length !== 2) {
    throw new Error("Invalid image data URL");
  }

  const meta = parts[0];      // "data:image/jpeg;base64"
  const base64Str = parts[1]; // just the base64

  // allow png / jpeg / jpg
  const metaMatch = meta.match(/^data:image\/(png|jpeg|jpg);base64$/i);
  if (!metaMatch) {
    throw new Error("Invalid image mime type (only PNG/JPEG allowed)");
  }

  const mime = meta.replace(/^data:/, "").replace(/;base64$/i, ""); // "image/png" etc
  const buffer = Buffer.from(base64Str, "base64");

  if (!buffer || !buffer.length) {
    throw new Error("Could not decode image");
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error("Image too large (max 10MB)");
  }

  const ext = mime === "image/png" ? ".png" : ".jpg";
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`;
  const filePath = path.join(UPLOADS_DIR, filename);

  fs.writeFileSync(filePath, buffer);
  return `/uploads/${filename}`;
}



// ========== AUTH MIDDLEWARE ==========
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    return res.status(401).json({ message: "No token provided" });
  }
  const token = header.split(" ")[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    return next();
  } catch (err) {
    console.error("auth error:", err && err.message);
    return res.status(401).json({ message: "Invalid or expired token" });
  }
}

// ========== AUTH ROUTES ==========
router.post("/signupapi", async (req, res) => {
  try {
    const { email, password, confirmPassword, Username } = req.body;
    if (!email || !password || !confirmPassword || !Username) {
      return res.status(400).json({ message: "Required fields missing" });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match" });
    }
    const existing = await User.findOne({
      email: email.trim().toLowerCase(),
    });
    if (existing)
      return res.status(400).json({ message: "Email already exists" });

    const hashed = await bcrypt.hash(password, 10);
    const user = new User({
      email: email.trim().toLowerCase(),
      password: hashed,
      Username: Username.trim(),
    });
    await user.save();
    return res.status(201).json({ message: "Account created successfully" });
  } catch (err) {
    console.error("signup error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

router.post("/loginapi", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res
        .status(400)
        .json({ message: "Email and password required" });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // ✅ NEW: block check
    if (user.isblock) {
      return res
        .status(403)
        .json({ message: "Your account has been blocked. Please contact support." });
    }

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign({ userId: user._id }, JWT_SECRET, {
      expiresIn: "1h",
    });

    return res.status(200).json({ token, message: "Login successful" });
  } catch (err) {
    console.error("login error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// ========== PROFILE ==========

// GET current user's profile
router.get("/profile", auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    return res.json(user);
  } catch (err) {
    console.error("profile error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});
// PUT /profile
router.put("/profile", auth, async (req, res) => {
  try {
    const { Username, email, profileImage } = req.body;
    const update = {};

    if (typeof Username === "string" && Username.trim() !== "") {
      update.Username = Username.trim();
    }

    // email uniqueness
    if (typeof email === "string" && email.trim() !== "") {
      const cleanEmail = email.trim().toLowerCase();
      const exists = await User.findOne({
        email: cleanEmail,
        _id: { $ne: req.userId },
      });
      if (exists) {
        return res.status(400).json({ message: "Email already in use" });
      }
      update.email = cleanEmail;
    }

    // profileImage: optional
    let newImagePath = null;
    let shouldDeleteOldImage = false;

    if (typeof profileImage === "string" && profileImage.trim() !== "") {
      const value = profileImage.trim();

      if (value.startsWith("data:")) {
        try {
          newImagePath = saveBase64Image(value);
          update.profileImage = newImagePath;
          shouldDeleteOldImage = true;
        } catch (err) {
          console.error("saveBase64Image error:", err);
          return res
            .status(400)
            .json({ message: err.message || "Invalid profile image" });
        }
      } else {
        if (value.length > 2000) {
          return res
            .status(400)
            .json({ message: "profileImage value too long" });
        }
        update.profileImage = value;
        shouldDeleteOldImage = true;
      }
    }

    if (Object.keys(update).length === 0) {
      return res
        .status(400)
        .json({ message: "No valid fields provided to update" });
    }

    const oldUser = await User.findById(req.userId).select("profileImage");
    const updated = await User.findByIdAndUpdate(req.userId, update, {
      new: true,
      runValidators: true,
    }).select("-password");

    // delete old image file if we stored a new one
    if (
      shouldDeleteOldImage &&
      oldUser &&
      oldUser.profileImage &&
      oldUser.profileImage.startsWith("/uploads/") &&
      oldUser.profileImage !== update.profileImage
    ) {
      try {
        const oldRel = oldUser.profileImage.replace(/^\//, "");
        const oldPath = path.join(__dirname, "..", oldRel);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch (err) {
        console.warn("Failed to delete old profile image:", err && err.message);
      }
    }

    return res.json({ message: "Profile updated", user: updated });
  } catch (err) {
    console.error("update profile error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});



// ========== CHANGE PASSWORD ==========
router.post("/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;
    if (!currentPassword || !newPassword || !confirmPassword)
      return res.status(400).json({ message: "All fields required" });
    if (newPassword !== confirmPassword)
      return res
        .status(400)
        .json({ message: "New passwords do not match" });
    if (newPassword.length < 6)
      return res
        .status(400)
        .json({ message: "New password must be at least 6 characters" });

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok)
      return res.status(400).json({ message: "Current password incorrect" });

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    return res.json({ message: "Password changed successfully" });
  } catch (err) {
    console.error("change password error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// ========== CREATE RECIPE (with image upload or base64 fallback) ==========
router.post(
  "/create-recipes",
  auth,
  upload.single("image"),
  async (req, res) => {
    try {
      console.log("BODY:", req.body);
      console.log("FILE:", req.file);

      let {
        recipeName,
        creatorName,
        ingredients,
        steps,
        difficulty,
        cookingTime,
        imageData,
      } = req.body;

      if (!recipeName || !creatorName) {
        return res
          .status(400)
          .json({ message: "recipeName and creatorName are required" });
      }

      // normalize lists
      try {
        ingredients = normalizeListField(ingredients);
        steps = normalizeListField(steps);
      } catch (e) {
        return res
          .status(400)
          .json({ message: "Invalid ingredients/steps format" });
      }

      // image priority: uploaded file > imageData (base64) > empty
      let imageUrl = "";
      if (req.file) {
        imageUrl = `/uploads/${req.file.filename}`;
      } else if (
        typeof imageData === "string" &&
        imageData.trim().startsWith("data:")
      ) {
        try {
          imageUrl = saveBase64Image(imageData.trim());
        } catch (err) {
          console.error("saveBase64Image error:", err);
          return res
            .status(400)
            .json({ message: err.message || "Invalid recipe image" });
        }
      }

      const recipe = new Recipe({
        image: imageUrl,
        recipeName: recipeName.trim(),
        creatorName: creatorName.trim(),
        ingredients,
        steps,
        difficulty: difficulty
          ? String(difficulty).trim().toLowerCase()
          : undefined,
        cookingTime: cookingTime ? Number(cookingTime) : undefined,
        creatorId: req.userId,
      });

      const saved = await recipe.save();
      return res.status(201).json({ message: "Recipe created", recipe: saved });
    } catch (err) {
      console.error("create recipe error:", err);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

// ========== LIST RECIPES (public) ==========
router.get("/recipes", async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 12));
    const skip = (page - 1) * limit;

    const search = req.query.search
      ? String(req.query.search).trim()
      : null;
    const difficulty = req.query.difficulty
      ? String(req.query.difficulty).toLowerCase().trim()
      : null;
    const creator = req.query.creator
      ? String(req.query.creator).trim()
      : null;

    const filter = {};
    if (search) {
      filter.$or = [
        { recipeName: new RegExp(search, "i") },
        { creatorName: new RegExp(search, "i") },
        { ingredients: new RegExp(search, "i") },
      ];
    }
    if (difficulty) filter.difficulty = difficulty;
    if (creator) filter.creatorName = new RegExp(creator, "i");

    const [total, recipes] = await Promise.all([
      Recipe.countDocuments(filter),
      Recipe.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ]);

    return res.json({
      page,
      limit,
      total,
      pages: Math.max(1, Math.ceil(total / limit)),
      recipes,
    });
  } catch (err) {
    console.error("list recipes error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// ========== GET SINGLE RECIPE (public) ==========
router.get("/recipes/:id", async (req, res) => {
  try {
    const recipe = await Recipe.findById(req.params.id);
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });
    return res.json(recipe);
  } catch (err) {
    console.error("get recipe error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// ========== USER'S OWN RECIPES ==========
router.get("/my-recipes", auth, async (req, res) => {
  try {
    const recipes = await Recipe.find({ creatorId: req.userId }).sort({
      createdAt: -1,
    });
    return res.json(recipes);
  } catch (err) {
    console.error("my recipes error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// ========== UPDATE RECIPE (owner only) ==========

// GET recipe for editing (only if you are the creator)
router.get("/recipesupdate/:id", auth, async (req, res) => {
  try {
    const recipe = await Recipe.findOne({
      _id: req.params.id,
      creatorId: req.userId,
    });
    if (!recipe)
      return res
        .status(404)
        .json({ message: "Recipe not found or unauthorized" });
    return res.json(recipe);
  } catch (err) {
    console.error("get recipe (update) error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

// PUT update recipe + optional new image
router.put(
  "/recipesupdate/:id",
  auth,
  upload.single("image"),
  async (req, res) => {
    try {
      // find recipe belonging to current user
      const recipe = await Recipe.findOne({
        _id: req.params.id,
        creatorId: req.userId,
      });
      if (!recipe)
        return res
          .status(404)
          .json({ message: "Recipe not found or unauthorized" });

      let {
        recipeName,
        creatorName,
        ingredients,
        steps,
        difficulty,
        cookingTime,
        imageData,
      } = req.body;

      const update = {};

      if (typeof recipeName === "string" && recipeName.trim() !== "") {
        update.recipeName = recipeName.trim();
      }
      if (typeof creatorName === "string" && creatorName.trim() !== "") {
        update.creatorName = creatorName.trim();
      }

      if (typeof ingredients !== "undefined") {
        try {
          update.ingredients = normalizeListField(ingredients);
        } catch (e) {
          return res
            .status(400)
            .json({ message: "Invalid ingredients format" });
        }
      }

      if (typeof steps !== "undefined") {
        try {
          update.steps = normalizeListField(steps);
        } catch (e) {
          return res.status(400).json({ message: "Invalid steps format" });
        }
      }

      if (typeof difficulty === "string" && difficulty.trim() !== "") {
        const d = difficulty.trim().toLowerCase();
        const allowed = ["easy", "medium", "hard"];
        if (!allowed.includes(d)) {
          return res.status(400).json({
            message: "difficulty must be one of: easy, medium, hard",
          });
        }
        update.difficulty = d;
      }

      if (typeof cookingTime !== "undefined" && cookingTime !== "") {
        const num = Number(cookingTime);
        if (!Number.isFinite(num) || num < 1) {
          return res
            .status(400)
            .json({ message: "cookingTime must be a positive number" });
        }
        update.cookingTime = num;
      }

      // handle image update
      let newImagePath = recipe.image;

      if (req.file) {
        // uploaded file
        newImagePath = `/uploads/${req.file.filename}`;
      } else if (
        typeof imageData === "string" &&
        imageData.trim().startsWith("data:")
      ) {
        try {
          newImagePath = saveBase64Image(imageData.trim());
        } catch (err) {
          console.error("saveBase64Image error:", err);
          return res
            .status(400)
            .json({ message: err.message || "Invalid recipe image" });
        }
      }

      // if we changed the image, remove old file
      if (newImagePath !== recipe.image && recipe.image) {
        try {
          const oldRel = recipe.image.replace(/^\//, "");
          const oldPath = path.join(__dirname, "..", oldRel);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch (err) {
          console.warn(
            "Failed to delete old recipe image:",
            err && err.message
          );
        }
      }
      update.image = newImagePath;

      // if nothing to update
      if (Object.keys(update).length === 0) {
        return res
          .status(400)
          .json({ message: "No valid fields provided to update" });
      }

      const updated = await Recipe.findByIdAndUpdate(recipe._id, update, {
        new: true,
        runValidators: true,
      });

      return res.json({ message: "Recipe updated", recipe: updated });
    } catch (err) {
      console.error("update recipe error:", err);
      return res.status(500).json({ message: "Internal Server Error" });
    }
  }
);

// ========== DELETE RECIPE (owner only) ==========
router.delete("/recipes/:id", auth, async (req, res) => {
  try {
    const recipe = await Recipe.findOne({
      _id: req.params.id,
      creatorId: req.userId,
    });
    if (!recipe)
      return res
        .status(404)
        .json({ message: "Recipe not found or unauthorized" });

    // remove DB entry
    await Recipe.findByIdAndDelete(req.params.id);

    // remove image file if present
    if (recipe.image) {
      try {
        const imgRel = recipe.image.replace(/^\//, "");
        const imgPath = path.join(__dirname, "..", imgRel);
        if (fs.existsSync(imgPath)) {
          fs.unlinkSync(imgPath);
        }
      } catch (err) {
        console.warn("Failed to delete image file:", err && err.message);
      }
    }

    return res.json({ message: "Recipe deleted" });
  } catch (err) {
    console.error("delete recipe error:", err);
    return res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
