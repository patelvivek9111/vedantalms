/** A stored calendar day the way people read it: "20 Jan 2027". */
module.exports = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
