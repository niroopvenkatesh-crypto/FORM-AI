'use strict';
const net = require('node:net');
const publicOrigin = process.env.FORM_PUBLIC_ORIGIN;
const site = publicOrigin ? new URL(publicOrigin) : null;
const secret = process.env.FORM_PROXY_SECRET;
if (site && (site.protocol !== 'https:' || site.origin !== publicOrigin || !secret || secret.length < 32))
  throw Error('Use a canonical HTTPS FORM_PUBLIC_ORIGIN and a FORM_PROXY_SECRET of at least 32 characters.');
const mail = !!(process.env.RESEND_API_KEY && process.env.FORM_MAIL_FROM);
function trusted(req) {
  if (!site) return true;
  const h = req.headers;
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
    h.host === site.host &&
    h['x-forwarded-proto'] === 'https' &&
    h['x-form-proxy'] === secret &&
    !!net.isIP(h['x-real-ip'] || '')
  );
}
function client(req) {
  const address = site ? req.headers['x-real-ip'] : req.socket.remoteAddress;
  return net.isIPv6(address) ? new URL('http://[' + address + ']/').hostname : address;
}
function headers(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('X-Frame-Options', 'DENY');
  if (site) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}
module.exports = {
  site,
  mail,
  trusted,
  client,
  headers,
  ttl: 604800000,
  minute: 60000,
  codeTTL: 900000,
  cookie: site ? '__Host-form_session' : 'form_session',
  attributes: '; HttpOnly; SameSite=Lax; Path=/' + (site ? '; Secure' : ''),
};
