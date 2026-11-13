// Strong, easy-to-type password: four groups of four characters, e.g.
// "k7Rm-4qPx-9TzW-2hNc" (~95 bits). Look-alike characters (0/O, 1/l/I) are left out.
const { randomInt } = require('crypto');

const CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generatePassword() {
  const group = () => Array.from({ length: 4 }, () => CHARS[randomInt(CHARS.length)]).join('');
  return [group(), group(), group(), group()].join('-');
}

module.exports = { generatePassword };
