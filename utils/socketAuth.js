const jwt = require('jsonwebtoken');
const User = require('../models/user.model');
const { extractTokenFromSocketHandshake } = require('../utils/authCookie');
const { resolveJwtSecret } = require('../utils/jwtSecret');

async function authenticateSocket(socket, next) {
  try {
    const token = extractTokenFromSocketHandshake(socket);

    if (!token) {
      return next(new Error('Authentication error: No token provided'));
    }

    const decoded = jwt.verify(token, resolveJwtSecret());

    // A signed-out token can't open a socket; a failed check lands in the catch and is refused too.
    const { isTokenRevoked, hashToken } = require('../services/tokenRevocation.service');
    if (await isTokenRevoked(token)) {
      return next(new Error('Authentication error: Session expired'));
    }
    socket.data = socket.data || {};
    socket.data.tokenHash = hashToken(token);
    socket.data.userId = String(decoded.id);

    const user = await User.findById(decoded.id).select('accountStatus tokenVersion role');
    if (!user) {
      return next(new Error('Authentication error: User not found'));
    }
    if (user.accountStatus === 'suspended') {
      return next(new Error('Authentication error: Account suspended'));
    }
    const tokenVersion = decoded.tv ?? 0;
    if (tokenVersion !== (user.tokenVersion || 0)) {
      return next(new Error('Authentication error: Session expired'));
    }

    socket.userId = decoded.id;
    socket.userRole = user.role || decoded.role;
    return next();
  } catch {
    return next(new Error('Authentication error: Invalid token'));
  }
}

module.exports = { authenticateSocket };
