const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** A saved code in words: "previousSchool", "login_granted" or "registrar.hold.placed" as "Previous school", "Login granted" or "Hold placed". */
module.exports = (code) =>
  capital(
    String(code ?? '')
      .replace(/^registrar\./, '')
      .replace(/[._]+/g, ' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .replace(/\b(sis|csv|zip|pdf|lms)\b/g, (w) => w.toUpperCase())
  );
