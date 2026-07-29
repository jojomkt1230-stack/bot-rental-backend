const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

let memoryUsers = [];
let initialized = false;

async function initializeStorage() {
  if (initialized) return;
  initialized = true;
  memoryUsers = [];
}

function resetStorage() {
  memoryUsers = [];
  initialized = false;
}

async function createUser({ username, password, role = 'user' }) {
  await initializeStorage();
  const normalized = String(username || '').trim().toLowerCase();
  if (!normalized) throw new Error('Username is required');
  if (memoryUsers.some((user) => user.username === normalized)) {
    throw new Error('User already exists');
  }
  const hashedPassword = await bcrypt.hash(password || '', 12);
  const user = {
    _id: uuidv4(),
    username: normalized,
    password: hashedPassword,
    role,
    diamonds: 0,
    botExpiry: null,
    activityLog: [],
    isActive: true,
    createdAt: new Date().toISOString()
  };
  memoryUsers.push(user);
  return user;
}

async function verifyCredentials(username, password) {
  await initializeStorage();
  const normalized = String(username || '').trim().toLowerCase();
  const user = memoryUsers.find((entry) => entry.username === normalized);
  if (!user || !user.isActive) {
    throw new Error('Invalid username or password');
  }

  const isMatch = await bcrypt.compare(password || '', user.password);
  if (!isMatch) {
    throw new Error('Invalid username or password');
  }

  const sessionToken = uuidv4();
  const token = jwt.sign(
    { userId: user._id, role: user.role, sessionToken },
    process.env.JWT_SECRET || 'fallback_secret',
    { expiresIn: '7d' }
  );

  return { token, user: { ...user, sessionToken } };
}

function getMemoryUserById(userId) {
  return memoryUsers.find((user) => user._id === userId) || null;
}

module.exports = {
  initializeStorage,
  resetStorage,
  createUser,
  verifyCredentials,
  getMemoryUserById,
  __getMemoryUsers: () => memoryUsers
};
