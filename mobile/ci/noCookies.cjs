/**
 * Loaded into the throwaway server. A simulator sends the website's cookie to localhost, but an iPhone won't send it to
 * the real server, so the test server leaves cookies out. The app then has to manage with its own saved sign-in.
 */
const http = require('node:http');

const { emit } = http.Server.prototype;
http.Server.prototype.emit = function withoutCookies(event, request, ...rest) {
  if (event === 'request' || event === 'upgrade') delete request.headers.cookie;
  return emit.call(this, event, request, ...rest);
};
