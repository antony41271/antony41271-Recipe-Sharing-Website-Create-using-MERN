const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    Username:{type:String},
    isadmin: { type: Boolean, default: false },
    isblock: { type: Boolean, default: false },
    profileImage: {type:String}
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);

module.exports = User;
