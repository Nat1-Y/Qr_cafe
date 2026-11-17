#!/usr/bin/env node
// Load the restaurant's real menu (with departments) into ONE branch, and/or
// take the old menu away. Plain JS + pg so it runs inside the production
// container (Coolify -> backend -> Terminal, folder /app).
//
//   node scripts/real-menu.js                                  list branches (pick the id)
//   node scripts/real-menu.js --branch <id> --add              add / update the real menu
//   node scripts/real-menu.js --branch <id> --remove-old       remove every other menu item
//   node scripts/real-menu.js --branch <id> --photos           put photos on the items
//   add --dry-run to any of them to see what would happen without saving.
//
// - Department (Bar1, Kitchen1, ...) is the item's section (main_category):
//   it decides where the order goes / prints.
// - Each item gets sku "RM-<hash of name + category + department>", so running --add
//   again updates prices instead of making copies.
// - --remove-old deletes items that were never ordered. Items that ARE on past
//   orders are only turned off and hidden from the QR menu, because order lines
//   keep only the item id (deleting would blank the names on old receipts).
// - Every change writes a sync event so the tills pick it up.
const path = require('path');
const crypto = require('crypto');
try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  // dotenv is optional (env is already set in Docker)
}
const { Client } = require('pg');

const SKU_PREFIX = 'RM-';

// Departments in the order staff see them. [slug stored on the item, name]
const DEPARTMENTS = [
  ['kitchen1', 'Kitchen1'],
  ['butcherywalkin', 'Butcherywalkin'],
  ['coffee', 'Coffee'],
  ['bar1', 'Bar1'],
  ['bar2', 'Bar2'],
  ['bar3', 'Bar3'],
  ['sportbar', 'Sportbar'],
];

// Categories (menu groups) in the order guests see them.
const CATEGORIES = [
  'Breakfast',
  'Lunch',
  'Main',
  'Fasting',
  'Butchery(ስጋ ቤት)',
  'Kitchen (ኪችን)',
  'Sides',
  'Cafe',
  'General',
  'Soft Drinks',
  'Beer',
  'Beverage',
  'Bar 3 (የሶስተኛው ባር)',
  'Liquor',
  'Liquor Vip',
];

// [name, category, department slug, price in birr, available]
// Copied from the old system's menu screen (2026-11-16).
const ITEMS = [
  // Bar 3 (የሶስተኛው ባር)
  ['Gorden half bottel', 'Bar 3 (የሶስተኛው ባር)', 'bar3', 6000, true],
  ['የአበሻ አረቄ (Habesha Araqe)', 'Bar 3 (የሶስተኛው ባር)', 'bar3', 100, true],
  // Beer
  ['ስፔሻል ቢራ (Special Beer)', 'Beer', 'bar1', 170, true],
  ['አዋሽ ተከሽኖ (Awash Tekesheno)', 'Beer', 'bar1', 1420, true],
  ['ድራፍት (Draft Beer)', 'Beer', 'bar1', 100, true],
  // Beverage
  ['1/2 jagamaster', 'Beverage', 'bar3', 7000, true],
  ['1/2 jagamaster bottel', 'Beverage', 'bar3', 7000, true],
  ['Absolut', 'Beverage', 'bar3', 10000, true],
  ['Absolute Vodka', 'Beverage', 'sportbar', 10000, true],
  ['Acacia', 'Beverage', 'bar2', 3000, true],
  ['Amarula double', 'Beverage', 'sportbar', 600, true],
  ['Areke shut', 'Beverage', 'sportbar', 100, true],
  ['Atochinia 0.5 litter', 'Beverage', 'bar3', 4500, true],
  ['Awash', 'Beverage', 'bar2', 1100, true],
  ['Awash', 'Beverage', 'bar1', 1100, true],
  ['Black Double', 'Beverage', 'bar3', 1000, true],
  ['Coffe Shot', 'Beverage', 'bar3', 300, true],
  ['Fernit shut', 'Beverage', 'sportbar', 400, true],
  ['Gold lavel bottel', 'Beverage', 'bar3', 25000, true],
  ['Gorden Bottle', 'Beverage', 'bar3', 11000, true],
  ['Gorden Double', 'Beverage', 'bar3', 700, true],
  ['Jagamaster shut', 'Beverage', 'sportbar', 400, true],
  ['Kamila', 'Beverage', 'bar2', 2000, true],
  ['Monkey Shoulder', 'Beverage', 'sportbar', 20000, true],
  ['Monkey Shoulder', 'Beverage', 'bar3', 20000, true],
  ['Red label whiskey', 'Beverage', 'bar3', 13000, true],
  ['Special beer (ስፔሻል ቢራ)', 'Beverage', 'bar2', 170, true],
  ['Srochinia 1 Lr', 'Beverage', 'bar3', 8000, true],
  ['Stochinia 0.5 litter', 'Beverage', 'sportbar', 4500, true],
  ['Stochinia 1Lr', 'Beverage', 'sportbar', 8000, true],
  ['Tanquarry bottel', 'Beverage', 'bar3', 12000, true],
  ['Tekila shut', 'Beverage', 'sportbar', 400, true],
  ['Tequila', 'Beverage', 'sportbar', 11000, true],
  ['Tequila', 'Beverage', 'bar3', 11000, true],
  ['ሳንቡካ ሻት', 'Beverage', 'bar3', 500, true],
  ['ስፔሻል ቢራ (Special Beer)', 'Beverage', 'sportbar', 200, true],
  ['ኖርማል ቢራ (Regular Beer)', 'Beverage', 'bar1', 150, true],
  ['ኖርማል ቢራ (Regular Beer)', 'Beverage', 'bar2', 150, true],
  ['ኖርማል ቢራ (Regular Beer)', 'Beverage', 'sportbar', 160, true],
  ['አማሩላ ደብል (Amarula double)', 'Beverage', 'bar3', 600, true],
  ['አኬሽያ', 'Beverage', 'bar1', 3000, true],
  ['ካሚላ', 'Beverage', 'bar1', 2000, true],
  ['ውሃ 1 ሊትር', 'Beverage', 'bar1', 120, true],
  ['ጃጋ ማስር Bottle (jaga Master)', 'Beverage', 'bar3', 14000, true],
  ['ጃጋ ሻት (jaga shot)', 'Beverage', 'bar3', 400, true],
  ['ገበታ', 'Beverage', 'bar1', 2500, true],
  ['ፈርኒት ሻት (Fernit shot)', 'Beverage', 'bar3', 400, true],
  // These three had no category in the old system.
  ['Jagamaster 1/2 bottel', 'Beverage', 'sportbar', 7000, true],
  ['Jagamaster bottel', 'Beverage', 'sportbar', 14000, true],
  ['Tea', 'General', 'coffee', 70, true],
  // Breakfast
  ['1 KG ጎድን ጥብስ (Rib Tibs)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['1 ኪሎ ሰላሽ (selash 1 Kg)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['1 ኪሎ ሸክላ (sekla 1 Kg)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['1 ኪሎ ወላንዶ (welando 1 Kg)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['1/2 ኪሎ ሰላሽ (selash 1/2 Kg)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['1/2 ኪሎ ሸክላ (sekla 1/2 Kg)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['1/2 ኪሎ ወላንዶ (welando 1/2 Kg)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['ሀፍ ሀፍ', 'Breakfast', 'butcherywalkin', 2500, true],
  ['ምላስ ሰንበር 1/2 ኪሎ (Mlas Senber 1/2 Kg)', 'Breakfast', 'butcherywalkin', 700, true],
  ['ምላስ ሰንበር 1ኪ.ግ (Mlas Senber 1 Kg)', 'Breakfast', 'butcherywalkin', 1400, true],
  ['ምጣድ ጥብስ (Mitad Tibs)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['ምጣድ ፍትፍት 1 ኪሎ (Mitad Fitfit 1 Kg)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['ምጣድ ፍትፍት 1/2 ኪሎ (Mitad Fitfit 1/2 Kg)', 'Breakfast', 'butcherywalkin', 1200, true],
  ['ስፔሻል ዱለት (Special Dulet)', 'Breakfast', 'kitchen1', 800, true],
  ['በእጅ በታሽ (Hand-kneaded/mixed meat)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['አርዛ (Arza)', 'Breakfast', 'butcherywalkin', 1200, true],
  ['ኩላሊት (Kidney)', 'Breakfast', 'butcherywalkin', 700, true],
  ['ኩንስፓኝ (Kunspagna)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['ዱለት (Dulet)', 'Breakfast', 'kitchen1', 700, true],
  ['ጎረድ ጎረድ (Gored Gored)', 'Breakfast', 'butcherywalkin', 2500, true],
  ['ጥብስ 1 ኪሎ (Tibs 1 Kg)', 'Breakfast', 'butcherywalkin', 5000, true],
  ['ጥብስ 1/2 ኪሎ (Tibs 1/2 Kg)', 'Breakfast', 'butcherywalkin', 2500, false],
  // Butchery(ስጋ ቤት)
  ['1 ኪሎ ዝልዝል', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 5000, true],
  ['1 ኪሎ ደቃቅ', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 5000, true],
  ['1/2 Gubet', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 300, true],
  ['1/2 ኪሎ ከረሜላ', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 2500, true],
  ['1/2 ኪሎ ዝልዝል', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 2500, true],
  ['1/2 ኪሎ ደቃቅ', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 2500, true],
  ['1/2 ኪሎ ፍትፍት', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 2500, true],
  ['ምጣድ ፍትፍት (Mitad Fitfit)', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 5000, true],
  ['የሚኒድ ጥብስ ስጋ 1 kg', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 4000, true],
  ['የሚኒድ ጥብስ ስጋ 1/2 kg', 'Butchery(ስጋ ቤት)', 'butcherywalkin', 2000, true],
  // Fasting
  ['ሀፍ ሀፍ (Half Half)', 'Fasting', 'kitchen1', 700, true],
  ['መኮረኒ (Macaroni)', 'Fasting', 'kitchen1', 500, true],
  ['ሰላጣ (Salad)', 'Fasting', 'kitchen1', 500, true],
  ['ሱፍ ፍትፍት (Suff Fitfit)', 'Fasting', 'kitchen1', 500, true],
  ['ሽሮ (Shiro)', 'Fasting', 'kitchen1', 500, true],
  ['በየአይነቱ (Beyaynetu / Mixed Platter)', 'Fasting', 'kitchen1', 500, true],
  ['ቲማቲም (Tomato Salad / Firfir)', 'Fasting', 'kitchen1', 500, true],
  ['አሳ ለብለብ (Fish Lebleb)', 'Fasting', 'kitchen1', 800, true],
  ['አሳ ኮተሌት (Fish Cutlet)', 'Fasting', 'kitchen1', 700, true],
  ['አሳ ጉላሽ (Fish Goulash)', 'Fasting', 'kitchen1', 700, true],
  ['የፆም ፍርፍር (Fasting Firfir)', 'Fasting', 'kitchen1', 500, true],
  ['ድንች (Potatoes)', 'Fasting', 'kitchen1', 200, true],
  ['ጎመን ክትፎ የፆም (Fasting Gomen Kitfo)', 'Fasting', 'kitchen1', 700, true],
  ['ፓስታ (Pasta)', 'Fasting', 'kitchen1', 500, true],
  // General
  ['Coffee', 'General', 'coffee', 70, true],
  ['ድራፍት (Draft Beer)', 'General', 'bar2', 100, true],
  // Kitchen (ኪችን)
  ['Foil', 'Kitchen (ኪችን)', 'kitchen1', 100, true],
  ['ጎመን ክትፎ በቅቤ', 'Kitchen (ኪችን)', 'kitchen1', 9000, true],
  // Liquor
  ['1/2 black label', 'Liquor', 'sportbar', 8500, true],
  ['1/2 black label', 'Liquor', 'bar1', 8500, true],
  ['1/2 black label', 'Liquor', 'bar3', 8500, true],
  ["ማከርስ ማርክ 1 ሊትር (Maker's Mark 1L)", 'Liquor', 'bar3', 18000, true],
  ['ሬሚ ማርቲን (Remy Martin XO)', 'Liquor', 'bar3', 80000, true],
  ['ሬድ ቡል (Red Bull)', 'Liquor', 'bar3', 1200, true],
  ['ሲልቨር ፓትሮን (Silver Patron)', 'Liquor', 'bar3', 27000, true],
  ['ብሉ ሌብል (Blue Label)', 'Liquor', 'bar3', 90000, true],
  ['ብላክ ሌብል (Black Label)', 'Liquor', 'bar3', 16000, true],
  ['ተኪላ ሻት (Tequila Shot)', 'Liquor', 'bar3', 400, true],
  ['ቺቫስ 18 (Chivas 18)', 'Liquor', 'bar3', 35000, true],
  ['ቺቫስ 21 (Chivas 21)', 'Liquor', 'bar3', 50000, true],
  ['ደብል ብላክ (Double Black)', 'Liquor', 'bar3', 18000, true],
  ['ዶንጁሊዮ (Don Julio)', 'Liquor', 'bar3', 25000, true],
  ['ግሌን ፊዲች 18 (Glenfiddich 18)', 'Liquor', 'bar3', 17000, true],
  ['ግላስ ወይን (Glass Wine)', 'Liquor', 'bar3', 400, true],
  ['ፕላቲነም ሌብል (Platinum Label)', 'Liquor', 'bar3', 35000, true],
  // Liquor Vip
  ['Gold lebel', 'Liquor Vip', 'bar1', 25000, true],
  ['Gorden Bottle', 'Liquor Vip', 'sportbar', 11000, true],
  ['Gorden Half Bottle', 'Liquor Vip', 'sportbar', 6000, true],
  ["ማከርስ ማርክ 1 ሊትር (Maker's Mark 1L) (VIP)", 'Liquor Vip', 'sportbar', 18500, true],
  ['ሬሚ ማርቲን (Remy Martin XO) (VIP)', 'Liquor Vip', 'sportbar', 80500, true],
  ['ሬድ ቡል (Red Bull) (VIP)', 'Liquor Vip', 'sportbar', 1200, true],
  ['ሲልቨር ፓትሮን (Silver Patron) (VIP)', 'Liquor Vip', 'sportbar', 27500, true],
  ['ብሉ ሌብል (Blue Label) (VIP)', 'Liquor Vip', 'sportbar', 90500, true],
  ['ብላክ ሌብል (Black Label) (VIP)', 'Liquor Vip', 'sportbar', 16000, true],
  ['ተኪላ ሻት (Tequila Shot) (VIP)', 'Liquor Vip', 'sportbar', 400, true],
  ['ቺቫስ 18 (Chivas 18) (VIP)', 'Liquor Vip', 'sportbar', 35500, true],
  ['ቺቫስ 21 (Chivas 21) (VIP)', 'Liquor Vip', 'sportbar', 50500, true],
  ['ደብል ብላክ (Double Black) (VIP)', 'Liquor Vip', 'sportbar', 18500, true],
  ['ዶንጁሊዮ (Don Julio) (VIP)', 'Liquor Vip', 'sportbar', 25000, true],
  ['ግሌን ፊዲች 18 (Glenfiddich 18) (VIP)', 'Liquor Vip', 'sportbar', 17500, true],
  ['ግላስ ወይን (Glass Wine) (VIP)', 'Liquor Vip', 'sportbar', 900, true],
  ['ፕላቲነም ሌብል (Platinum Label) (VIP)', 'Liquor Vip', 'sportbar', 35500, true],
  // Lunch
  ['1/2 KG ጎድን ጥብስ (Rib Tibs)', 'Lunch', 'butcherywalkin', 2500, true],
  ['1/2 KG ፍቅሬ ስፔሻል (Fikre Special)', 'Lunch', 'butcherywalkin', 4500, true],
  ['ሀፍ ሀፍ ወላንዶ (Half Half Welando)', 'Lunch', 'kitchen1', 2300, false],
  ['ቁርጥ ስጋ 1 Kg (Qurt / Raw Meat)', 'Lunch', 'butcherywalkin', 5000, true],
  ['ቁርጥ ስጋ 1/2 ኪሎ (Qurt / Raw Meat 1/2 Kg)', 'Lunch', 'butcherywalkin', 2500, true],
  ['ቦዘና ሽሮ (Bozena Shiro)', 'Lunch', 'kitchen1', 700, true],
  ['አርዛ (Arza)', 'Lunch', 'kitchen1', 1200, false],
  ['ክትፎ (Kitfo)', 'Lunch', 'kitchen1', 2000, true],
  ['ወላንዶ (Welando)', 'Lunch', 'kitchen1', 2300, false],
  ['ዝማሞጃት (Zimamojat)', 'Lunch', 'kitchen1', 900, true],
  ['ጎመን / ጥብስ ሀፍ/ሀፍ', 'Lunch', 'kitchen1', 1200, true],
  ['ጥብስ 1 ኪሎ (Tibs 1 Kg)', 'Lunch', 'kitchen1', 4600, false],
  ['ጥብስ 1/2 ኪሎ (Tibs 1/2 Kg)', 'Lunch', 'kitchen1', 2300, false],
  ['ፍቅሬ ስፔሻል (Fikre Special)', 'Lunch', 'butcherywalkin', 6500, true],
  // Main
  ['ስጋ ፍርፍር / ቆንጣ ፍርፍር', 'Main', 'kitchen1', 800, true],
  ['ተጋቢኖ (Tegabino)', 'Main', 'kitchen1', 500, true],
  ['አዋሽ ተከሽኖ (Awash Tekesheno)', 'Main', 'bar2', 1420, false],
  ['ጎመን ጥብስ (Gomun Tibs)', 'Main', 'kitchen1', 700, true],
  ['ጭቅና ጥብስ', 'Main', 'kitchen1', 1000, true],
  // Sides
  ['ቆጮ (Kocho)', 'Sides', 'kitchen1', 50, true],
  ['ውሃ 1 ሊትር (Water 1L)', 'Sides', 'bar2', 120, true],
  ['ውሃ 1/2 ሊትር (Water 0.5L)', 'Sides', 'bar2', 100, true],
  ['ዳቦ (Bread)', 'Sides', 'kitchen1', 50, true],
  ['ጭማሪ ቅቤ', 'Sides', 'kitchen1', 300, true],
  // Soft Drinks
  ['ለስላሳ መጠጦች (Soft Drinks)', 'Soft Drinks', 'bar2', 150, true],
  ['ለስላሳ መጠጦች (Soft Drinks)', 'Soft Drinks', 'bar1', 150, true],
  ['አምቦ ውሃ (Ambo Mineral Water)', 'Soft Drinks', 'bar1', 150, true],
  ['ውሃ 1 ሊትር (Water 1L)', 'Soft Drinks', 'bar2', 120, false],
  ['ውሃ 1/2 ሊትር (Water 0.5L)', 'Soft Drinks', 'bar1', 100, true],
  // Cafe
  ['ፍቅሬ ስፔሻል (Fikre Special - Half)', 'Cafe', 'butcherywalkin', 4500, true],
];

// Photos (web/public/menu/<file>.webp) by item name. Every item with that
// name gets the photo, in every department. Only clear matches: an item with
// no photo that really shows it is left without one.
const PHOTOS = {
  // Bar
  'የአበሻ አረቄ (Habesha Araqe)': 'bar-araqe',
  'Areke shut': 'bar-araqe',
  'ስፔሻል ቢራ (Special Beer)': 'menu-special-beer',
  'Special beer (ስፔሻል ቢራ)': 'menu-special-beer',
  'ኖርማል ቢራ (Regular Beer)': 'menu-beer',
  'ድራፍት (Draft Beer)': 'menu-draft',
  'ብሉ ሌብል (Blue Label)': 'menu-blue-label',
  'ብሉ ሌብል (Blue Label) (VIP)': 'menu-blue-label',
  'ብላክ ሌብል (Black Label)': 'bar-black-label',
  'ብላክ ሌብል (Black Label) (VIP)': 'bar-black-label',
  '1/2 black label': 'bar-black-label',
  'ደብል ብላክ (Double Black)': 'menu-double-black',
  'ደብል ብላክ (Double Black) (VIP)': 'menu-double-black',
  'Black Double': 'menu-double-black',
  'ፕላቲነም ሌብል (Platinum Label)': 'menu-platinum',
  'ፕላቲነም ሌብል (Platinum Label) (VIP)': 'menu-platinum',
  'ሬሚ ማርቲን (Remy Martin XO)': 'menu-remy',
  'ሬሚ ማርቲን (Remy Martin XO) (VIP)': 'menu-remy',
  'ሬድ ቡል (Red Bull)': 'bar-red-bull',
  'ሬድ ቡል (Red Bull) (VIP)': 'bar-red-bull',
  'ሲልቨር ፓትሮን (Silver Patron)': 'bar-patron',
  'ሲልቨር ፓትሮን (Silver Patron) (VIP)': 'bar-patron',
  'ተኪላ ሻት (Tequila Shot)': 'bar-tequila-shot',
  'ተኪላ ሻት (Tequila Shot) (VIP)': 'bar-tequila-shot',
  'Tekila shut': 'bar-tequila-shot',
  'ቺቫስ 21 (Chivas 21)': 'menu-chivas21',
  'ቺቫስ 21 (Chivas 21) (VIP)': 'menu-chivas21',
  'ግሌን ፊዲች 18 (Glenfiddich 18)': 'bar-glenfiddich',
  'ግሌን ፊዲች 18 (Glenfiddich 18) (VIP)': 'bar-glenfiddich',
  'ግላስ ወይን (Glass Wine)': 'menu-wine',
  'ግላስ ወይን (Glass Wine) (VIP)': 'menu-wine',
  // Soft drinks, water, coffee
  'ለስላሳ መጠጦች (Soft Drinks)': 'menu-soft-drinks',
  'አምቦ ውሃ (Ambo Mineral Water)': 'menu-ambo',
  'ውሃ 1 ሊትር (Water 1L)': 'menu-water',
  'ውሃ 1/2 ሊትር (Water 0.5L)': 'menu-water',
  'ውሃ 1 ሊትር': 'menu-water',
  'Coffee': 'menu-coffee',
  // Food
  'ፍቅሬ ስፔሻል (Fikre Special - Half)': 'dish-feast-platter',
  '1/2 KG ፍቅሬ ስፔሻል (Fikre Special)': 'dish-feast-platter',
  'ፍቅሬ ስፔሻል (Fikre Special)': 'dish-feast-platter',
  'ክትፎ (Kitfo)': 'dish-kitfo',
  'ወላንዶ (Welando)': 'dish-welando',
  'ሀፍ ሀፍ ወላንዶ (Half Half Welando)': 'dish-half-welando',
  '1 ኪሎ ወላንዶ (welando 1 Kg)': 'dish-welando',
  '1/2 ኪሎ ወላንዶ (welando 1/2 Kg)': 'dish-welando',
  // Butchery (Butcherywalkin)
  '1 KG ጎድን ጥብስ (Rib Tibs)': 'dish-brazier-tibs',
  '1/2 KG ጎድን ጥብስ (Rib Tibs)': 'dish-brazier-tibs',
  '1 ኪሎ ሸክላ (sekla 1 Kg)': 'shekla-tibs',
  '1/2 ኪሎ ሸክላ (sekla 1/2 Kg)': 'shekla-tibs',
  'ሀፍ ሀፍ': 'dish-half-welando',
  'ምጣድ ጥብስ (Mitad Tibs)': 'dish-mitad-tibs',
  'ምጣድ ፍትፍት 1 ኪሎ (Mitad Fitfit 1 Kg)': 'dish-injera-tibs',
  'ምጣድ ፍትፍት 1/2 ኪሎ (Mitad Fitfit 1/2 Kg)': 'dish-injera-tibs',
  'ምጣድ ፍትፍት (Mitad Fitfit)': 'dish-injera-tibs',
  '1/2 ኪሎ ፍትፍት': 'dish-injera-tibs',
  'ኩላሊት (Kidney)': 'kulalit-tibs',
  'ኩንስፓኝ (Kunspagna)': 'menu-kunspagna',
  'ጎረድ ጎረድ (Gored Gored)': 'gored-gored',
  'ጥብስ 1 ኪሎ (Tibs 1 Kg)': 'dish-pan-tibs',
  'ጥብስ 1/2 ኪሎ (Tibs 1/2 Kg)': 'dish-tibs-closeup',
  '1 ኪሎ ዝልዝል': 'dish-stone-tibs',
  '1/2 ኪሎ ዝልዝል': 'dish-stone-tibs',
  '1 ኪሎ ደቃቅ': 'dish-kitfo',
  '1/2 ኪሎ ደቃቅ': 'dish-kitfo',
  'በእጅ በታሽ (Hand-kneaded/mixed meat)': 'dish-kitfo-clay',
  // Kitchen extras
  'ጎመን ክትፎ የፆም (Fasting Gomen Kitfo)': 'menu-gomen',
  'ጎመን ክትፎ በቅቤ': 'menu-gomen',
  'ሀፍ ሀፍ (Half Half)': 'menu-fasting-half',
  'ሰላጣ (Salad)': 'menu-salad',
  'ድንች (Potatoes)': 'menu-potatoes',
  'ቲማቲም (Tomato Salad / Firfir)': 'menu-timatim',
  'ጭማሪ ቅቤ': 'menu-butter',
  'ዶንጁሊዮ (Don Julio)': 'bar-don-julio',
  'ዶንጁሊዮ (Don Julio) (VIP)': 'bar-don-julio',
  "ማከርስ ማርክ 1 ሊትር (Maker's Mark 1L)": 'bar-makers-mark',
  "ማከርስ ማርክ 1 ሊትር (Maker's Mark 1L) (VIP)": 'bar-makers-mark',
  'ቁርጥ ስጋ 1 Kg (Qurt / Raw Meat)': 'raw-kurt-overhead',
  'ቁርጥ ስጋ 1/2 ኪሎ (Qurt / Raw Meat 1/2 Kg)': 'raw-kurt-awaze',
  'ጭቅና ጥብስ': 'dish-chiqna-tibs',
  'ስጋ ፍርፍር / ቆንጣ ፍርፍር': 'menu-siga-firfir',
  'የፆም ፍርፍር (Fasting Firfir)': 'menu-fasting-firfir',
  'ቦዘና ሽሮ (Bozena Shiro)': 'menu-bozena-shiro',
  'ሽሮ (Shiro)': 'menu-shiro',
  'በየአይነቱ (Beyaynetu / Mixed Platter)': 'menu-beyaynetu',
  'ተጋቢኖ (Tegabino)': 'menu-tegabino',
  'አሳ ጉላሽ (Fish Goulash)': 'menu-fish-goulash',
  'አሳ ለብለብ (Fish Lebleb)': 'menu-fish-lebleb',
  'አሳ ኮተሌት (Fish Cutlet)': 'menu-fish-cutlet',
  'መኮረኒ (Macaroni)': 'menu-macaroni',
  'ፓስታ (Pasta)': 'menu-pasta',
  'ቆጮ (Kocho)': 'menu-kocho',
  'ዳቦ (Bread)': 'menu-bread',
};

// Sets image_url on this script's items. An item whose photo the owner
// uploaded in the dashboard (image not under /menu/) is left alone.
async function addPhotos(client, branch) {
  const names = new Set(ITEMS.map(([name]) => name));
  for (const name of Object.keys(PHOTOS)) {
    if (!names.has(name)) throw new Error(`Photo listed for "${name}", which is not on the menu`);
  }
  let set = 0;
  let kept = 0;
  let cleared = 0;
  for (const [name, category, dept] of ITEMS) {
    const file = PHOTOS[name];
    if (!file) {
      // No good photo for this item: take off one this script put on before
      // (e.g. the old Dulet photo). Owner uploads are never touched.
      const { rows } = await client.query(
        `UPDATE menu_items SET image_url = NULL, updated_at = now()
          WHERE branch_id = $1 AND sku = $2 AND image_url LIKE '/menu/%'
          RETURNING id`,
        [branch.id, skuFor(name, category, dept)],
      );
      if (rows.length) {
        await emit(client, branch, 'MENU_ITEM_UPDATED', 'update', rows[0].id, await fullItem(client, rows[0].id));
        cleared++;
      }
      continue;
    }
    const url = `/menu/${file}.webp`;
    const { rows } = await client.query(
      `UPDATE menu_items SET image_url = $3, updated_at = now()
        WHERE branch_id = $1 AND sku = $2
          AND (image_url IS NULL OR image_url = '' OR image_url LIKE '/menu/%')
          AND image_url IS DISTINCT FROM $3
        RETURNING id`,
      [branch.id, skuFor(name, category, dept), url],
    );
    if (rows.length) {
      await emit(client, branch, 'MENU_ITEM_UPDATED', 'update', rows[0].id, await fullItem(client, rows[0].id));
      set++;
    } else {
      kept++;
    }
  }
  const withPhoto = ITEMS.filter(([name]) => PHOTOS[name]).length;
  console.log(
    `Photos: ${set} items got a new photo, ${kept} already had it (or the owner uploaded their own), ` +
      `${cleared} wrong photos taken off. ${ITEMS.length - withPhoto} items have no matching photo.`,
  );
}

const slugify = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/(^-|-$)/g, '');

const skuFor = (name, category, dept) =>
  SKU_PREFIX + crypto.createHash('sha1').update(`${name}|${category}|${dept}`).digest('hex').slice(0, 16);

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}
const has = (name) => process.argv.includes(`--${name}`);

async function emit(client, branch, eventType, operation, id, payload) {
  await client.query(
    `INSERT INTO sync_events (event_type, entity_type, entity_id, operation, business_id, branch_id, payload, version)
     VALUES ($1, 'menu_item', $2, $3, $4, $5, $6, 1)`,
    [eventType, id, operation, branch.business_id, branch.id, JSON.stringify(payload)],
  );
}

async function fullItem(client, id) {
  const { rows } = await client.query('SELECT * FROM menu_items WHERE id = $1', [id]);
  const item = rows[0];
  const { rows: cats } = await client.query(
    `SELECT c.* FROM menu_item_categories mic JOIN categories c ON c.id = mic.category_id
      WHERE mic.menu_item_id = $1`,
    [id],
  );
  return {
    ...item,
    predefined_notes: Array.isArray(item.meta?.predefined_notes) ? item.meta.predefined_notes : [],
    categories: cats,
  };
}

async function listBranches(client) {
  const { rows } = await client.query(
    `SELECT b.id, b.name AS branch, bu.name AS business,
            (SELECT count(*) FROM menu_items m WHERE m.branch_id = b.id) AS items
       FROM branches b JOIN businesses bu ON bu.id = b.business_id
      WHERE b.deleted_at IS NULL
      ORDER BY bu.name, b.name`,
  );
  console.log('Branches (use the id with --branch):\n');
  for (const r of rows) {
    console.log(`  ${r.id}   ${r.business} / ${r.branch}   (${r.items} menu items now)`);
  }
}

async function addMenu(client, branch) {
  // Departments (sections)
  for (const [i, [slug, name]] of DEPARTMENTS.entries()) {
    await client.query(
      `INSERT INTO main_categories (business_id, branch_id, name, slug, display_order, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (branch_id, slug) DO UPDATE
         SET name = EXCLUDED.name, display_order = EXCLUDED.display_order, is_active = true, updated_at = now()`,
      [branch.business_id, branch.id, name, slug, i + 1],
    );
  }

  // Categories (menu groups)
  const catIds = new Map();
  for (const [i, name] of CATEGORIES.entries()) {
    const { rows } = await client.query(
      `INSERT INTO categories (business_id, branch_id, name, slug, display_order, type, is_active)
       VALUES ($1, $2, $3, $4, $5, 'main', true)
       ON CONFLICT (branch_id, slug) DO UPDATE
         SET name = EXCLUDED.name, display_order = EXCLUDED.display_order, is_active = true, updated_at = now()
       RETURNING id`,
      [branch.business_id, branch.id, name, slugify(name), i + 1],
    );
    catIds.set(name, rows[0].id);
  }

  let created = 0;
  let updated = 0;
  const seen = new Set();
  for (const [name, category, dept, price, available] of ITEMS) {
    if (!catIds.has(category)) throw new Error(`Unknown category "${category}" for ${name}`);
    if (!DEPARTMENTS.some(([slug]) => slug === dept)) throw new Error(`Unknown department "${dept}" for ${name}`);
    const sku = skuFor(name, category, dept);
    if (seen.has(sku)) throw new Error(`Same item listed twice: ${name} (${category}, ${dept})`);
    seen.add(sku);

    const { rows: existing } = await client.query(
      'SELECT id FROM menu_items WHERE branch_id = $1 AND sku = $2',
      [branch.id, sku],
    );
    let id;
    if (existing.length) {
      id = existing[0].id;
      await client.query(
        `UPDATE menu_items
            SET name = $2, price = $3, category = $4, main_category = $5, is_available = $6,
                meta = (coalesce(meta, '{}'::jsonb) - 'qr_hidden' - 'retired' - 'main_category')
                       || '{"source":"real-menu"}'::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [id, name, price.toFixed(2), slugify(category), dept, available],
      );
      updated++;
    } else {
      const { rows } = await client.query(
        `INSERT INTO menu_items (business_id, branch_id, name, price, category, main_category, type, is_available, sku, meta)
         VALUES ($1, $2, $3, $4, $5, $6, 'cafe', $7, $8, $9)
         RETURNING id`,
        [
          branch.business_id, branch.id, name, price.toFixed(2), slugify(category), dept, available, sku,
          JSON.stringify({ predefined_notes: [], source: 'real-menu' }),
        ],
      );
      id = rows[0].id;
      created++;
    }
    await client.query('DELETE FROM menu_item_categories WHERE menu_item_id = $1', [id]);
    await client.query(
      `INSERT INTO menu_item_categories (business_id, branch_id, menu_item_id, category_id) VALUES ($1, $2, $3, $4)`,
      [branch.business_id, branch.id, id, catIds.get(category)],
    );
    const full = await fullItem(client, id);
    await emit(
      client, branch,
      existing.length ? 'MENU_ITEM_UPDATED' : 'MENU_ITEM_CREATED',
      existing.length ? 'update' : 'create',
      id, full,
    );
  }
  console.log(`Real menu: ${created} added, ${updated} updated (${ITEMS.length} items in the list).`);
  const counts = {};
  for (const [, , dept] of ITEMS) counts[dept] = (counts[dept] || 0) + 1;
  for (const [slug, name] of DEPARTMENTS) console.log(`  ${name}: ${counts[slug] || 0} items`);
}

async function removeOld(client, branch) {
  const { rows: old } = await client.query(
    `SELECT m.id, m.name,
            EXISTS (SELECT 1 FROM order_items oi WHERE oi.menu_item_id = m.id OR oi.menu_id = m.id) AS ordered
       FROM menu_items m
      WHERE m.branch_id = $1 AND (m.sku IS NULL OR m.sku NOT LIKE $2)`,
    [branch.id, `${SKU_PREFIX}%`],
  );
  let deleted = 0;
  let hidden = 0;
  for (const item of old) {
    if (item.ordered) {
      await client.query(
        `UPDATE menu_items
            SET is_available = false,
                meta = coalesce(meta, '{}'::jsonb) || '{"qr_hidden":true,"retired":true}'::jsonb,
                updated_at = now()
          WHERE id = $1`,
        [item.id],
      );
      await emit(client, branch, 'MENU_ITEM_UPDATED', 'update', item.id, await fullItem(client, item.id));
      hidden++;
    } else {
      await client.query('DELETE FROM menu_items WHERE id = $1', [item.id]);
      await emit(client, branch, 'MENU_ITEM_DELETED', 'delete', item.id, { id: item.id });
      deleted++;
    }
  }

  // Turn off old groups and sections that no longer have any item for sale.
  const { rowCount: catsOff } = await client.query(
    `UPDATE categories c SET is_active = false, updated_at = now()
      WHERE c.branch_id = $1 AND c.is_active
        AND NOT EXISTS (
          SELECT 1 FROM menu_item_categories mic JOIN menu_items m ON m.id = mic.menu_item_id
           WHERE mic.category_id = c.id AND m.sku LIKE $2)`,
    [branch.id, `${SKU_PREFIX}%`],
  );
  const { rowCount: deptsOff } = await client.query(
    `UPDATE main_categories mc SET is_active = false, updated_at = now()
      WHERE mc.branch_id = $1 AND mc.is_active
        AND mc.slug <> ALL($2::text[])`,
    [branch.id, DEPARTMENTS.map(([slug]) => slug)],
  );
  console.log(
    `Old menu: ${deleted} deleted, ${hidden} turned off and hidden (they are on past orders). ` +
      `${catsOff} old groups and ${deptsOff} old sections turned off.`,
  );
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const branchId = arg('branch');
    if (!branchId) {
      await listBranches(client);
      return;
    }
    const add = has('add');
    const remove = has('remove-old');
    const photos = has('photos');
    if (!add && !remove && !photos) {
      console.error('Say what to do: --add, --remove-old and/or --photos');
      process.exit(1);
    }
    const { rows } = await client.query(
      `SELECT b.id, b.business_id, b.name, bu.name AS business
         FROM branches b JOIN businesses bu ON bu.id = b.business_id WHERE b.id::text = $1`,
      [branchId],
    );
    if (!rows.length) throw new Error(`No branch with id ${branchId}. Run without --branch to see the list.`);
    const branch = rows[0];
    const dryRun = has('dry-run');
    console.log(`Branch: ${branch.business} / ${branch.name}${dryRun ? '   (DRY RUN - nothing is saved)' : ''}\n`);

    await client.query('BEGIN');
    if (add) await addMenu(client, branch);
    if (remove) await removeOld(client, branch);
    if (photos) await addPhotos(client, branch);
    if (dryRun) {
      await client.query('ROLLBACK');
      console.log('\nDry run done. Nothing was saved.');
    } else {
      await client.query('COMMIT');
      console.log('\nDone. Saved.');
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Failed, nothing was saved:', err.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main();
