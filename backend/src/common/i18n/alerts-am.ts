// GENERATED FILE — do not edit. Edit shared/i18n/am/alerts.ts and run `node scripts/sync-shared.mjs`.
// Alerts: the bell, and the messages a phone shows while the web app is
// closed. The server also has a copy of this list, because it writes the phone
// messages itself (backend/src/modules/web-push).
export const alerts: Record<string, string> = {
  // Guests (QR orders)
  "New QR order #{n}": "አዲስ የQR ኦርደር #{n}",
  "New QR order": "አዲስ የQR ኦርደር",
  "Table {n}": "ጠረጴዛ {n}",
  "Table {n} is calling a waiter": "ጠረጴዛ {n} ዌይተር እየጠራ ነው",
  "Table {n} is asking for the bill": "ጠረጴዛ {n} ቢል እየጠየቀ ነው",
  "Table {n} can't finish paying by {how}": "ጠረጴዛ {n} በ{how} መክፈል አልቻለም",
  "A guest can't finish paying by {how}": "አንድ እንግዳ በ{how} መክፈል አልቻለም",
  "They tried {tries} times to pay {amount}. We could not check it. Please go and help them.":
    "{amount} ለመክፈል {tries} ጊዜ ሞክረዋል። ማረጋገጥ አልተቻለም። እባክዎ ሄደው ይርዷቸው።",
  "They tried {tries} times to pay {amount}. We could not check it. Why: {reason} Please go and help them.":
    "{amount} ለመክፈል {tries} ጊዜ ሞክረዋል። ማረጋገጥ አልተቻለም። ምክንያቱ፦ {reason} እባክዎ ሄደው ይርዷቸው።",

  // Expenses the control person wrote
  "{name} paid {amount}": "{name} {amount} ከፍሏል",
  "Control person paid {amount}": "ኮንትሮሉ {amount} ከፍሏል",
  "For: {what}": "ለ፦ {what}",
  "{name} changed an expense": "{name} ወጪ ቀይሯል",
  "Control person changed an expense": "ኮንትሮሉ ወጪ ቀይሯል",
  "Was: {what} {amount}. Now: {what2} {amount2}": "በፊት፦ {what} {amount}። አሁን፦ {what2} {amount2}",

  // Cash the control person took from a cashier
  "{name} took {amount} cash from {cashier}": "{name} ከ{cashier} {amount} ካሽ ተቀብሏል",
  "Control person took {amount} cash from {cashier}": "ኮንትሮሉ ከ{cashier} {amount} ካሽ ተቀብሏል",
  "{name} took {amount} cash from a cashier": "{name} ከአንድ ካሸር {amount} ካሽ ተቀብሏል",
  "Bono {bono} · System {system} · Cash {amount} short": "ቦኖ {bono} · ሲስተም {system} · ካሽ {amount} ጎድሏል",
  "Bono {bono} · System {system} · Cash {amount} over": "ቦኖ {bono} · ሲስተም {system} · ካሽ {amount} በልጧል",
  "Bono {bono} · System {system} · All match.": "ቦኖ {bono} · ሲስተም {system} · ሁሉም እኩል ነው።",

  // Buying
  "Buying request {code} waits for your OK": "የግዢ ጥያቄ {code} የእርስዎን ፈቃድ ይጠብቃል",
  "Buy order {code} waits for your OK": "የግዢ ኦርደር {code} የእርስዎን ፈቃድ ይጠብቃል",
  "Return {code} waits for your OK": "የእቃ መመለስ {code} የእርስዎን ፈቃድ ይጠብቃል",
  "{by} sent it. Approve, send back or reject.": "የላከው {by}። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} sent it. “{reason}”. Approve, send back or reject.": "የላከው {by}። “{reason}”። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} sent it. From {supplier}. Approve, send back or reject.": "የላከው {by}። ከ{supplier}። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} sent it. To {supplier}. Approve, send back or reject.": "የላከው {by}። ወደ {supplier}። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} fixed it and sent it again. Approve, send back or reject.": "{by} አስተካክሎ እንደገና ልኳል። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} fixed it and sent it again. “{reason}”. Approve, send back or reject.":
    "{by} አስተካክሎ እንደገና ልኳል። “{reason}”። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} fixed it and sent it again. From {supplier}. Approve, send back or reject.":
    "{by} አስተካክሎ እንደገና ልኳል። ከ{supplier}። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "{by} fixed it and sent it again. To {supplier}. Approve, send back or reject.":
    "{by} አስተካክሎ እንደገና ልኳል። ወደ {supplier}። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።",
  "Your buying request {code} was approved": "የግዢ ጥያቄዎ {code} ጸድቋል",
  "Your buying request {code} was sent back to you": "የግዢ ጥያቄዎ {code} ወደ እርስዎ ተመልሷል",
  "Your buying request {code} was rejected": "የግዢ ጥያቄዎ {code} ውድቅ ሆኗል",
  "Your buy order {code} was approved": "የግዢ ኦርደርዎ {code} ጸድቋል",
  "Your buy order {code} was sent back to you": "የግዢ ኦርደርዎ {code} ወደ እርስዎ ተመልሷል",
  "Your buy order {code} was rejected": "የግዢ ኦርደርዎ {code} ውድቅ ሆኗል",
  "Your return {code} was approved": "የእቃ መመለስዎ {code} ጸድቋል",
  "Your return {code} was sent back to you": "የእቃ መመለስዎ {code} ወደ እርስዎ ተመልሷል",
  "Your return {code} was rejected": "የእቃ መመለስዎ {code} ውድቅ ሆኗል",
  "By {by}.": "በ{by}።",
  "By {by}. Fix this: {note}": "በ{by}። ይህን ያስተካክሉ፦ {note}",
  "By {by}. Why: {note}": "በ{by}። ምክንያቱ፦ {note}",
  "Fix this: {note}": "ይህን ያስተካክሉ፦ {note}",
  "Why: {note}": "ምክንያቱ፦ {note}",
  "{code} is approved. You can buy it now": "{code} ጸድቋል። አሁን መግዛት ይችላሉ",
  "Goods are coming: {code}": "እቃ እየመጣ ነው፦ {code}",
  "From {supplier} was ordered. Count the goods when they come.": "ከ{supplier} ታዝዟል። እቃው ሲመጣ ይቁጠሩ።",
  "A buy order was ordered. Count the goods when they come.": "እቃ ታዝዟል። ሲመጣ ይቁጠሩ።",
  "Goods are late: {code}": "እቃው ዘግይቷል፦ {code}",
  "The goods from {supplier} should have come 1 day ago. Call the supplier, or count the goods if they came.":
    "የ{supplier} እቃ ከ1 ቀን በፊት መምጣት ነበረበት። አቅራቢው ጋር ይደውሉ፣ ከመጣ ደግሞ ይቁጠሩ።",
  "The goods from {supplier} should have come {days} days ago. Call the supplier, or count the goods if they came.":
    "የ{supplier} እቃ ከ{days} ቀን በፊት መምጣት ነበረበት። አቅራቢው ጋር ይደውሉ፣ ከመጣ ደግሞ ይቁጠሩ።",

  // Store requests
  "Item request #{number}: {store} asks for items from {from}": "የእቃ ጥያቄ #{number}፦ {store} ከ{from} እቃ ጠይቋል",
  "Item request #{number} from {store} needs your OK": "የ{store} የእቃ ጥያቄ #{number} የእርስዎን ፈቃድ ይጠብቃል",
  "Purchase request #{number} from {store} needs your OK": "የ{store} የግዢ ጥያቄ #{number} የእርስዎን ፈቃድ ይጠብቃል",
  "Item request #{number} is done. The items are in {store}.": "የእቃ ጥያቄ #{number} ተጠናቋል። እቃዎቹ {store} ውስጥ ናቸው።",
  "Item request #{number} was sent back to you": "የእቃ ጥያቄ #{number} ወደ እርስዎ ተመልሷል",
  "Purchase request #{number} was sent back to you": "የግዢ ጥያቄ #{number} ወደ እርስዎ ተመልሷል",
  "Purchase request #{number} was approved": "የግዢ ጥያቄ #{number} ጸድቋል",
  "{store} changed some amounts.": "{store} አንዳንድ ብዛቶችን ቀይሯል።",
  "New to buy: request #{number} for {store}": "አዲስ የሚገዛ፦ ጥያቄ #{number} ለ{store}",
  "Bought: request #{number} for {store}. Please receive it.": "ተገዝቷል፦ ጥያቄ #{number} ለ{store}። እባክዎ ይቀበሉ።",
  "Received: request #{number} is in {store}": "ገብቷል፦ የጥያቄ #{number} እቃ {store} ውስጥ ነው",
  // F&B check (platform switch "F&B manager checks purchases")
  "Bought: request #{number} for {store}. Please check it.": "ተገዝቷል፦ ጥያቄ #{number} ለ{store}። እባክዎ ይፈትሹ።",
  "F&B checked request #{number} for {store}. Please give the final OK.":
    "የምግብና መጠጥ ኃላፊ ጥያቄ #{number}ን ለ{store} ፈትሿል። እባክዎ የመጨረሻ ፈቃድ ይስጡ።",
  "F&B changed some amounts.": "የምግብና መጠጥ ኃላፊው አንዳንድ ብዛቶችን ቀይሯል።",
  "Request #{number} is done. The items are in {store}.": "ጥያቄ #{number} ተጠናቋል። እቃዎቹ {store} ውስጥ ገብተዋል።",
  "Request #{number} was sent back to you. Please fix it and buy again.":
    "ጥያቄ #{number} ወደ እርስዎ ተመልሷል። እባክዎ አስተካክለው እንደገና ይግዙ።",
  "Request #{number} was sent back to you. Please check it again.": "ጥያቄ #{number} ወደ እርስዎ ተመልሷል። እባክዎ እንደገና ይፈትሹ።",

  // Places that are not clean
  "Please clean: {place} (from {by})": "እባክዎ ያጽዱ፦ {place} (ከ{by})",
  "Cleaned: {place} (by {by})": "ተጸድቷል፦ {place} (በ{by})",
  "Not clean yet: {place} (from {by})": "ገና አልጸዳም፦ {place} (ከ{by})",

  // Cleaning, profit, debts, fines
  "1 cleaning job is not done": "1 የጽዳት ስራ አልተሰራም",
  "{count} cleaning jobs are not done": "{count} የጽዳት ስራዎች አልተሰሩም",
  "{list}. Tap Done when they are finished.": "{list}። ሲያልቁ “ተጠናቋል” የሚለውን ይጫኑ።",
  "{list} and {n} more. Tap Done when they are finished.": "{list} እና ሌሎች {n}። ሲያልቁ “ተጠናቋል” የሚለውን ይጫኑ።",
  "Today is a loss: {amount}": "ዛሬ ኪሳራ ነው፦ {amount}",
  "Profit is low today: {percent}%": "የዛሬ ትርፍ ዝቅተኛ ነው፦ {percent}%",
  "Total sales {sales}, expenses {costs}, profit {profit}. Your target is {target}%.":
    "ጠቅላላ ሽያጭ {sales}፣ ወጪ {costs}፣ ትርፍ {profit}። ግብዎ {target}% ነው።",
  "{n} people need to pay their debt": "{n} ሰዎች ዱቤያቸውን መክፈል አለባቸው",
  "{name} owes {amount}": "{name} {amount} ዱቤ አለበት",
  "You got a warning": "ማስጠንቀቂያ ደርሶዎታል",
  "You got a fine": "ቅጣት ደርሶዎታል",

  // Switches in the bell
  "Sound": "ድምጽ",
  "Ring loud for about 4 seconds. Tap to stop.": "ለ4 ሰከንድ ያህል ጮክ ብሎ ይደውላል። ለማቆም ስክሪኑን ይንኩ።",
  "Vibrate": "ንዝረት",
  "Shake the phone hard for about 4 seconds.": "ስልኩ ለ4 ሰከንድ ያህል በኃይል ይነዝራል።",

  // Turning phone alerts on (the bell)
  "When the app is closed": "አፑ ሲዘጋም",
  "Show alerts on this phone even when the app is closed.": "አፑ ቢዘጋም ማሳወቂያ እዚህ ስልክ ላይ ይታያል።",
  "Get alerts when the app is closed": "አፑ ሲዘጋም ማሳወቂያ ያግኙ",
  "Your phone will tell you, even when this app is closed.": "ይህ አፕ ቢዘጋም ስልክዎ ይነግርዎታል።",
  "Turn on": "አብራ",
  "Phone alerts are on.": "የስልክ ማሳወቂያ በርቷል።",
  "Phone alerts are blocked. Open the phone's settings for this site and allow notifications.":
    "የስልክ ማሳወቂያ ታግዷል። የስልክዎ ሴቲንግ ውስጥ ገብተው ለዚህ ገጽ Notifications ይፍቀዱ።",
  "On iPhone: tap Share, then “Add to Home Screen”. Open the app from there, then turn this on.":
    "በአይፎን፦ Share ይጫኑ፣ ከዚያ “Add to Home Screen” ይምረጡ። አፑን ከዚያ ከፍተው ይህን ያብሩ።",
  "We couldn't turn on phone alerts. Please try again.": "የስልክ ማሳወቂያ ማብራት አልተቻለም። እባክዎ እንደገና ይሞክሩ።",
  "Send a test to this phone": "ወደዚህ ስልክ ሙከራ ላክ",
  "Test sent. It comes in a few seconds.": "ሙከራው ተልኳል። ከጥቂት ሰከንድ በኋላ ይደርሳል።",
  "We couldn't send the test. Please try again.": "ሙከራውን መላክ አልተቻለም። እባክዎ እንደገና ይሞክሩ።",
  "Phone alerts work": "የስልክ ማሳወቂያ ይሰራል",
  "You will get alerts here, even when the app is closed.": "አፑ ቢዘጋም ማሳወቂያ እዚህ ይደርስዎታል።",
  "Alert settings": "የማሳወቂያ ሴቲንግ",
  "This phone can't get alerts.": "ይህ ስልክ ማሳወቂያ መቀበል አይችልም።",

  // Order tablets (kitchen / bar screens)
  "New order #{n}": "አዲስ ኦርደር #{n}",
  "New order": "አዲስ ኦርደር",
  "More items for order #{n}": "ለኦርደር #{n} ተጨማሪ መጥቷል",
  "More items for an order": "ለአንድ ኦርደር ተጨማሪ መጥቷል",
  "Order #{n} is ready": "ኦርደር #{n} ደርሷል",
  "An order is ready": "አንድ ኦርደር ደርሷል",
  "Table {n} · {name}": "ጠረጴዛ {n} · {name}",
  "No table · {name}": "ጠረጴዛ የለም · {name}",
  "Takeaway · {name}": "ቴክአዌይ · {name}",

  // Workflow A
  "The owner approved request #{number}. Buy the items for {amount} birr.": "ባለቤቱ ጥያቄ #{number}ን አጽድቋል። እቃዎቹን በ{amount} ብር ይግዙ።",
  "For {store}": "ለ{store}",
  "Bought: request #{number}. Spent {spent} of {total} birr. Please check it.":
    "ተገዝቷል፦ ጥያቄ #{number}። ከ{total} ብር ውስጥ {spent} ብር ወጥቷል። እባክዎ ይዩት።",
  "{amount} birr is still with the purchaser.": "{amount} ብር ገዢው ጋር ቀርቷል።",
  // Item requests: the one who asked and the giving store hear each step.
  "{store} said OK to request #{number}. Now the owner.": "{store} ጥያቄ #{number}ን ተቀብሏል። አሁን ባለቤቱ ጋር ነው።",
  "Item request #{number} is done. The items went from {from} to {store}.":
    "የእቃ ጥያቄ #{number} ተጠናቋል። እቃዎቹ ከ{from} ወደ {store} ሄደዋል።",
  "Item request #{number} was cancelled": "የእቃ ጥያቄ #{number} ተሰርዟል",
  "Purchase request #{number} was cancelled": "የግዢ ጥያቄ #{number} ተሰርዟል",
};
