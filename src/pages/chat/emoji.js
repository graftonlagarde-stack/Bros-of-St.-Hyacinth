// ─── SEED DATA ────────────────────────────────────────────────────────────────
export const EMOJI_CATEGORIES = [
  // ── Smileys & People ──────────────────────────────────────────────────────
  // Faces
  { label:"😀", emojis:[
    "😀","😃","😄","😁","😆","😅","🤣","😂","🙂","🙃","🫠","😉","😊","😇",
    "🥰","😍","🤩","😘","😗","☺️","😚","😙","🥲","😋","😛","😜","🤪","😝","🤑",
    "🤗","🤭","🫢","🫣","🤫","🤔","🫡","🤐","🤨","😐","😑","😶","🫥","😶‍🌫️",
    "😏","😒","🙄","😬","😮‍💨","🤥","🫨","🙂‍↔️","🙂‍↕️",
    "😌","😔","😪","🤤","😴","🥱",
    "😷","🤒","🤕","🤢","🤧","🥵","🥶","🥴","😵","😵‍💫","🤯",
    "🤠","🥳","🥸","😎","🤓","🧐",
    "😕","🫤","😟","🙁","☹️","😮","😯","😲","😳","🥺","🥹",
    "😦","😧","😨","😰","😥","😢","😭","😱","😖","😣","😞","😓","😩","😫",
    "😤","😠","😡","🤬","😈","👿","💀","☠️","💩","🤡","👹","👺","👻","👽","👾","🤖",
    "😺","😸","😹","😻","😼","😽","🙀","😿","😾",
    // Hand gestures & body
    "👋","🤚","🖐️","✋","🖖","🫱","🫲","🫳","🫴","🫷","🫸",
    "👌","🤌","🤏","✌️","🤞","🫰","🤟","🤘","🤙",
    "👈","👉","👆","🖕","👇","☝️","🫵",
    "👍","👎","✊","👊","🤛","🤜",
    "👏","🫶","🙌","👐","🤲","🤝","🙏",
    "✍️","💅","🤳","💪","🦾","🦿",
    "🦵","🦶","👂","🦻","👃",
    "🫀","🫁","🧠","🦷","🦴","👀","👁️","👅","👄","🫦","🫂",
    // People
    "👶","🧒","👦","👧","🧑","👱","👨","🧔","🧔‍♂️","🧔‍♀️",
    "👨‍🦰","👨‍🦱","👨‍🦳","👨‍🦲",
    "👩","👩‍🦰","🧑‍🦰","👩‍🦱","🧑‍🦱","👩‍🦳","🧑‍🦳","👩‍🦲","🧑‍🦲",
    "👱‍♀️","👱‍♂️","🧓","👴","👵",
    "🙍","🙍‍♂️","🙍‍♀️","🙎","🙎‍♂️","🙎‍♀️",
    "🙅","🙅‍♂️","🙅‍♀️","🙆","🙆‍♂️","🙆‍♀️",
    "💁","💁‍♂️","💁‍♀️","🙋","🙋‍♂️","🙋‍♀️",
    "🧏","🧏‍♂️","🧏‍♀️","🙇","🙇‍♂️","🙇‍♀️",
    "🤦","🤦‍♂️","🤦‍♀️","🤷","🤷‍♂️","🤷‍♀️",
    // People with roles
    "👮","👮‍♂️","👮‍♀️","🕵️","🕵️‍♂️","🕵️‍♀️",
    "💂","💂‍♂️","💂‍♀️","🥷","👷","👷‍♂️","👷‍♀️",
    "🫅","🤴","👸","👳","👳‍♂️","👳‍♀️","👲","🧕",
    "🤵","🤵‍♂️","🤵‍♀️","👰","👰‍♂️","👰‍♀️",
    "🤰","🫃","🫄","🤱","👩‍🍼","👨‍🍼","🧑‍🍼",
    "👼","🎅","🤶","🧑‍🎄",
    "🦸","🦸‍♂️","🦸‍♀️","🦹","🦹‍♂️","🦹‍♀️",
    "🧙","🧙‍♂️","🧙‍♀️","🧚","🧚‍♂️","🧚‍♀️",
    "🧛","🧛‍♂️","🧛‍♀️","🧜","🧜‍♂️","🧜‍♀️",
    "🧝","🧝‍♂️","🧝‍♀️","🧞","🧞‍♂️","🧞‍♀️","🧟","🧟‍♂️","🧟‍♀️","🧌",
    // People activities
    "💆","💆‍♂️","💆‍♀️","💇","💇‍♂️","💇‍♀️",
    "🚶","🚶‍♂️","🚶‍♀️","🚶‍♂️‍➡️","🚶‍➡️","🚶‍♀️‍➡️",
    "🧍","🧍‍♂️","🧍‍♀️","🧎","🧎‍♂️","🧎‍♀️","🧎‍♂️‍➡️","🧎‍➡️","🧎‍♀️‍➡️",
    "🧑‍🦯","👨‍🦯","👩‍🦯","🧑‍🦯‍➡️","👨‍🦯‍➡️","👩‍🦯‍➡️",
    "🧑‍🦼","👨‍🦼","👩‍🦼","🧑‍🦼‍➡️","👨‍🦼‍➡️","👩‍🦼‍➡️",
    "🧑‍🦽","👨‍🦽","👩‍🦽","🧑‍🦽‍➡️","👨‍🦽‍➡️","👩‍🦽‍➡️",
    "🏃","🏃‍♂️","🏃‍♀️","🏃‍♂️‍➡️","🏃‍➡️","🏃‍♀️‍➡️",
    "💃","🕺","🕴️","👯","👯‍♂️","👯‍♀️",
    "🧖","🧖‍♂️","🧖‍♀️",
    // Families & couples
    "👫","👬","👭","💏","👩‍❤️‍💋‍👨","👨‍❤️‍💋‍👨","👩‍❤️‍💋‍👩",
    "💑","👩‍❤️‍👨","👨‍❤️‍👨","👩‍❤️‍👩",
    "👪","👨‍👩‍👦","👨‍👩‍👧","👨‍👩‍👧‍👦","👨‍👩‍👦‍👦","👨‍👩‍👧‍👧",
    "👨‍👦","👨‍👦‍👦","👨‍👧","👨‍👧‍👦","👨‍👧‍👧",
    "👩‍👦","👩‍👦‍👦","👩‍👧","👩‍👧‍👦","👩‍👧‍👧",
  ]},
  // ── Animals & Nature ──────────────────────────────────────────────────────
  { label:"🐶", emojis:[
    // Animals – mammals
    "🐵","🐒","🦍","🦧","🐶","🐕","🦮","🐕‍🦺","🐩","🐺","🦊","🦝",
    "🐱","🐈","🐈‍⬛","🪶","🐓","🦃","🦤","🦚","🦜","🦢","🦩","🕊️",
    "🐇","🦝","🦨","🦡","🦫","🦦","🦥","🐁","🐀","🐿️","🦔",
    "🐾","🐉","🐲",
    "🐻","🐼","🐨","🐯","🦁","🐮","🐷","🐽","🐸","🐵",
    "🙈","🙉","🙊","🐔","🐧","🐦","🐦‍🔥","🐤","🐣","🐥","🦆","🦅","🦉","🦇",
    "🐺","🐗","🐴","🦄","🫎","🫏","🐝","🪱","🐛","🦋","🐌","🐞","🐜","🪲",
    "🦟","🦗","🪳","🕷️","🦂","🐢","🐍","🦎","🦖","🦕",
    "🐙","🦑","🦐","🦞","🦀","🪸","🐡","🐠","🐟","🐬","🐳","🐋","🦈","🦭",
    "🐊","🐅","🐆","🦓","🦍","🦧","🦣","🐘","🦛","🦏",
    "🐪","🐫","🦒","🦘","🦬","🐃","🐂","🐄","🐎","🐖","🐏","🐑","🦙","🐐","🦌",
    "🐕","🐩","🦮","🐕‍🦺","🐈","🐈‍⬛",
    // Plants & nature
    "🌵","🎄","🌲","🌳","🌴","🪵","🌱","🌿","☘️","🍀","🎍","🪴","🎋",
    "🍃","🍂","🍁","🪺","🪹","🪸","🍄","🍄‍🟫","🐚","🪨","🌾","💐",
    "🌷","🪷","🌹","🥀","🌺","🌸","🌼","🌻",
    // Sky & weather
    "🌞","🌝","🌛","🌜","🌚","🌕","🌖","🌗","🌘","🌑","🌒","🌓","🌔",
    "🌙","🌟","⭐","🌠","🌌","☀️","🌤️","⛅","🌥️","☁️","🌦️","🌧️",
    "⛈️","🌩️","🌨️","❄️","☃️","⛄","🌬️","🌀","🌈","🌂","☂️","☔","⛱️",
    "⚡","🔥","💧","💦","🫧","🌊","🌫️","💨","🌪️","🌡️","☄️",
  ]},
  // ── Food & Drink ──────────────────────────────────────────────────────────
  { label:"🍎", emojis:[
    // Fruit
    "🍇","🍈","🍉","🍊","🍋","🍋‍🟩","🍌","🍍","🥭","🍎","🍏","🍐","🍑","🍒",
    "🍓","🫐","🥝","🍅","🫒","🥥",
    // Vegetables
    "🥑","🍆","🥔","🍠","🫚","🫛","🥐","🥯","🍞","🥖","🥨","🧀","🥚","🍳",
    "🧈","🥞","🧇","🥓","🥩","🍗","🍖","🦴","🌭","🍔","🍟","🍕",
    "🫓","🥙","🧆","🌮","🌯","🫔","🥗","🥘","🫕","🍝","🍜","🍲","🍛",
    "🍣","🍱","🥟","🦪","🍤","🍙","🍘","🍥","🥮","🍢",
    "🧂","🥫",
    // Sweets & snacks
    "🍱","🍘","🍙","🍚","🍛","🍜","🍝","🍞","🍟","🍠",
    "🧁","🍰","🎂","🍮","🍭","🍬","🍫","🍿","🍩","🍪","🌰","🥜","🍯",
    // Drinks
    "🧃","🥤","🧋","🍵","☕","🫖","🍺","🍻","🥂","🍷","🥃","🍸","🍹","🧉","🍾","🧊",
    // Utensils
    "🥄","🍴","🍽️","🥣","🥡","🥢",
  ]},
  // ── Activity ──────────────────────────────────────────────────────────────
  { label:"⚽", emojis:[
    // Sports
    "⚽","🏀","🏈","⚾","🥎","🎾","🏐","🏉","🥏","🎱","🪀","🏓","🏸",
    "🏒","🏑","🥍","🏏","🪃","🥅","⛳","🪁","🛝","🎣","🤿","🎽","🎿","🛷","🥌",
    // Sports people
    "🧗","🧗‍♂️","🧗‍♀️","🤺","🏇","⛷️","🏂",
    "🏌️","🏌️‍♂️","🏌️‍♀️","🏄","🏄‍♂️","🏄‍♀️",
    "🚣","🚣‍♂️","🚣‍♀️","🧘","🧘‍♂️","🧘‍♀️",
    "🏊","🏊‍♂️","🏊‍♀️","⛹️","⛹️‍♂️","⛹️‍♀️",
    "🏋️","🏋️‍♂️","🏋️‍♀️","🚴","🚴‍♂️","🚴‍♀️","🚵","🚵‍♂️","🚵‍♀️",
    // Games & awards
    "🎯","🎳","🏆","🥇","🥈","🥉","🏅","🎖️","🏵️","🎗️","🎫","🎟️",
    // Arts & entertainment
    "🎪","🤹","🤹‍♂️","🤹‍♀️","🎭","🩰","🎨","🖼️","🎬","🎤","🎧","🎼",
    "🎹","🥁","🪘","🎷","🪗","🎺","🎸","🪕","🎻","🪈",
    // Games
    "🎲","♟️","🎮","🕹️","🧩","🪆","🪅","🎠","🎡","🎢",
  ]},
  // ── Travel & Places ───────────────────────────────────────────────────────
  { label:"✈️", emojis:[
    // Ground transport
    "🚗","🚕","🚙","🚌","🚎","🏎️","🚓","🚑","🚒","🚐","🛻","🚚","🚛","🚜",
    "🏍️","🛵","🛺","🚲","🛴","🛹","🛼","🚏","🛣️","🛤️","🛞","⛽",
    "🚨","🚥","🚦","🛑","🚧",
    // Water transport
    "⚓","🪝","⛵","🚤","🛥️","🛳️","⛴️","🚢",
    // Air & space
    "✈️","🛩️","🛫","🛬","🪂","💺","🚁","🚟","🚠","🚡","🛰️","🚀","🛸",
    // Rail
    "🚂","🚃","🚄","🚅","🚆","🚇","🚈","🚉","🚊","🚝","🚞","🚋",
    // Globe & map
    "🌍","🌎","🌏","🌐","🗺️","🧭","🪐","💫","⭐","🌟",
    // Places & landmarks
    "🏔️","⛰️","🌋","🗻","🏕️","🏖️","🏜️","🏝️","🏞️","🏟️","🏛️","🏗️",
    "🧱","🪨","🪵","🛖","🏘️","🏚️","🏠","🏡","🏢","🏣","🏤","🏥","🏦",
    "🏨","🏩","🏪","🏫","🏬","🏭","🏯","🏰","💒","🗼","🗽","⛪",
    "🕌","🛕","🕍","⛩️","🕋","⛲","⛺",
    // Scenes
    "🌁","🌃","🏙️","🌄","🌅","🌆","🌇","🌉","🌌","🌠","🎇","🎆","🗾",
  ]},
  // ── Objects ───────────────────────────────────────────────────────────────
  { label:"💡", emojis:[
    // Clothing & accessories (Apple puts these in Objects)
    "👓","🕶️","🥽","🌂","☂️",
    "👔","👕","👖","🧣","🧤","🧥","🥼","🦺","👗","👘","🥻","🩱","👙","🩲","🩳",
    "👚","🩴","👠","👡","🥿","👢","👞","👟","🥾","🧢","👒","🎩","🪖","⛑️",
    "💄","💍","💼","👛","👜","🎒","🧳",
    // Music & sound
    "🔇","🔈","🔉","🔊","📢","📣","📯","🔔","🔕",
    "🎵","🎶","🎙️","🎚️","🎛️","📻",
    // Tech
    "📱","📲","☎️","📞","📟","📠","🔋","🪫","🔌","💻","🖥️","🖨️","⌨️",
    "🖱️","🖲️","💽","💾","💿","📀","📼","📷","📸","📹","🎥","📽️","🎞️",
    "📺","📡","🔭","🔬",
    // Time
    "⏱️","⏲️","⏰","🕰️","⌛","⏳","🧭",
    // Light & tools
    "💡","🔦","🕯️","🪔","🧯","🛢️",
    "💰","💴","💵","💶","💷","💸","💳","🪙","💹",
    // Books & writing
    "📈","📉","📊","📋","📌","📍","✂️","🗂️","📁","📂","🗒️","🗓️",
    "📆","📅","📇","📃","📄","📑","🗃️","🗄️","🗑️",
    "📓","📔","📒","📕","📗","📘","📙","📚","📖","🔖","🏷️",
    "✉️","📧","📨","📩","📪","📫","📬","📭","📮","🗳️","📦","📯",
    "📝","✏️","✒️","🖊️","🖋️","🖌️","🖍️","📏","📐",
    // Locks & tools
    "🔑","🗝️","🔒","🔓","🔏","🔐",
    "🔨","🪓","⛏️","⚒️","🛠️","🗡️","⚔️","🔫","🪃","🛡️","🪚","🔧","🪛",
    "🔩","⚙️","🗜️","⚖️","🦯","🔗","⛓️","🪝","🧲","🪜","🧰","🪤",
    // Science & medical
    "⚗️","🔭","🔬","🩺","🩻","💉","🩸","💊","🩹","🩼",
    // Other objects
    "🚬","⚰️","🪦","⚱️","🗿","🪬","🧿","🪆","🪅",
    "💎","🔮","🪄","💈","🧸",
    "🪞","🪟","🛋️","🪑","🛏️","🚪","🪠","🧴","🧷","🧹","🧺","🪣",
    "🧻","🧼","🫧","🪥","🧽","🪒","🛒","🛍️",
  ]},
  // ── Symbols ───────────────────────────────────────────────────────────────
  { label:"❤️", emojis:[
    // Hearts
    "❤️","🧡","💛","💚","💙","🩵","💜","🖤","🩶","🤍","🤎","💔",
    "❤️‍🔥","❤️‍🩹","❣️","💕","💞","💓","💗","💖","💘","💝","💟",
    // Religious & zodiac
    "☮️","✝️","☯️","🕉️","✡️","🔯","🛐","⛎",
    "♈","♉","♊","♋","♌","♍","♎","♏","♐","♑","♒","♓",
    // Misc symbols
    "🆔","⚛️","🉑","☢️","☣️","📴","📳","🈶","🈚","🈸","🈺","🈷️","✴️",
    "🆚","💮","🉐","㊙️","㊗️","🈵","🈹","🈲",
    "🅰️","🅱️","🆎","🆑","🅾️","🆘",
    "❌","⭕","🛑","⛔","📛","🚫","💯","💢","♨️",
    "🚷","🚯","🚳","🚱","🔞","📵","🚭",
    "❗","❕","❓","❔","‼️","⁉️","🔅","🔆","〽️","⚠️","🚸",
    "🔱","⚜️","🔰","♻️","✅","🈯","💹","❎","🌐","💠","Ⓜ️","🌀","💤",
    "🏧","🚾","♿","🅿️","🛗","🈳","🈂️","🛂","🛃","🛄","🛅",
    "🚹","🚺","🚼","⚧️","🚻","🚮","🎦","📶","🈁","🔣","ℹ️",
    "🔤","🔡","🔠","🆖","🆗","🆙","🆒","🆕","🆓",
    "0️⃣","1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣","8️⃣","9️⃣","🔟","🔢","#️⃣","*️⃣",
    "⏏️","▶️","⏸️","⏹️","⏺️","⏭️","⏮️","⏩","⏪","⏫","⏬","◀️","🔼","🔽",
    "➡️","⬅️","⬆️","⬇️","↗️","↘️","↙️","↖️","↕️","↔️","↪️","↩️","⤴️","⤵️",
    "🔀","🔁","🔂","🔄","🔃",
    "➕","➖","➗","✖️","🟰","♾️","💲","💱","™️","©️","®️","〰️","➰","➿",
    "🔚","🔙","🔛","🔝","🔜","✔️","☑️",
    "🔘","🔴","🟠","🟡","🟢","🔵","🟣","⚫","⚪","🟤",
    "🔺","🔻","🔷","🔶","🔹","🔸","🔳","🔲",
    "▪️","▫️","◾","◽","◼️","◻️","🟥","🟧","🟨","🟩","🟦","🟪","⬛","⬜","🟫",
    "💬","💭","🗯️","💤","♠️","♣️","♥️","♦️","🃏","🀄","🎴",
  ]},
  // ── Flags ─────────────────────────────────────────────────────────────────
  { label:"🏁", emojis:[
    "🏁","🚩","🎌","🏴","🏳️","🏳️‍🌈","🏳️‍⚧️","🏴‍☠️",
    "🇦🇨","🇦🇩","🇦🇪","🇦🇫","🇦🇬","🇦🇮","🇦🇱","🇦🇲","🇦🇴","🇦🇶","🇦🇷","🇦🇸","🇦🇹","🇦🇺","🇦🇼","🇦🇽","🇦🇿",
    "🇧🇦","🇧🇧","🇧🇩","🇧🇪","🇧🇫","🇧🇬","🇧🇭","🇧🇮","🇧🇯","🇧🇱","🇧🇲","🇧🇳","🇧🇴","🇧🇶","🇧🇷","🇧🇸","🇧🇹","🇧🇻","🇧🇼","🇧🇾","🇧🇿",
    "🇨🇦","🇨🇨","🇨🇩","🇨🇫","🇨🇬","🇨🇭","🇨🇮","🇨🇰","🇨🇱","🇨🇲","🇨🇳","🇨🇴","🇨🇵","🇨🇷","🇨🇺","🇨🇻","🇨🇼","🇨🇽","🇨🇾","🇨🇿",
    "🇩🇪","🇩🇬","🇩🇯","🇩🇰","🇩🇲","🇩🇴","🇩🇿",
    "🇪🇦","🇪🇨","🇪🇪","🇪🇬","🇪🇭","🇪🇷","🇪🇸","🇪🇹","🇪🇺",
    "🇫🇮","🇫🇯","🇫🇰","🇫🇲","🇫🇴","🇫🇷",
    "🇬🇦","🇬🇧","🇬🇩","🇬🇪","🇬🇫","🇬🇬","🇬🇭","🇬🇮","🇬🇱","🇬🇲","🇬🇳","🇬🇵","🇬🇶","🇬🇷","🇬🇸","🇬🇹","🇬🇺","🇬🇼","🇬🇾",
    "🇭🇰","🇭🇲","🇭🇳","🇭🇷","🇭🇹","🇭🇺",
    "🇮🇨","🇮🇩","🇮🇪","🇮🇱","🇮🇲","🇮🇳","🇮🇴","🇮🇶","🇮🇷","🇮🇸","🇮🇹",
    "🇯🇪","🇯🇲","🇯🇴","🇯🇵",
    "🇰🇪","🇰🇬","🇰🇭","🇰🇮","🇰🇲","🇰🇳","🇰🇵","🇰🇷","🇰🇼","🇰🇾","🇰🇿",
    "🇱🇦","🇱🇧","🇱🇨","🇱🇮","🇱🇰","🇱🇷","🇱🇸","🇱🇹","🇱🇺","🇱🇻","🇱🇾",
    "🇲🇦","🇲🇨","🇲🇩","🇲🇪","🇲🇫","🇲🇬","🇲🇭","🇲🇰","🇲🇱","🇲🇲","🇲🇳","🇲🇴","🇲🇵","🇲🇶","🇲🇷","🇲🇸","🇲🇹","🇲🇺","🇲🇻","🇲🇼","🇲🇽","🇲🇾","🇲🇿",
    "🇳🇦","🇳🇨","🇳🇪","🇳🇫","🇳🇬","🇳🇮","🇳🇱","🇳🇴","🇳🇵","🇳🇷","🇳🇺","🇳🇿",
    "🇴🇲",
    "🇵🇦","🇵🇪","🇵🇫","🇵🇬","🇵🇭","🇵🇰","🇵🇱","🇵🇲","🇵🇳","🇵🇷","🇵🇸","🇵🇹","🇵🇼","🇵🇾",
    "🇶🇦",
    "🇷🇪","🇷🇴","🇷🇸","🇷🇺","🇷🇼",
    "🇸🇦","🇸🇧","🇸🇨","🇸🇩","🇸🇪","🇸🇬","🇸🇭","🇸🇮","🇸🇯","🇸🇰","🇸🇱","🇸🇲","🇸🇳","🇸🇴","🇸🇷","🇸🇸","🇸🇹","🇸🇻","🇸🇽","🇸🇾","🇸🇿",
    "🇹🇦","🇹🇨","🇹🇩","🇹🇫","🇹🇬","🇹🇭","🇹🇯","🇹🇰","🇹🇱","🇹🇲","🇹🇳","🇹🇴","🇹🇷","🇹🇹","🇹🇻","🇹🇼","🇹🇿",
    "🇺🇦","🇺🇬","🇺🇲","🇺🇳","🇺🇸","🇺🇾","🇺🇿",
    "🇻🇦","🇻🇨","🇻🇪","🇻🇬","🇻🇮","🇻🇳","🇻🇺",
    "🇼🇫","🇼🇸","🇽🇰",
    "🇾🇪","🇾🇹","🇿🇦","🇿🇲","🇿🇼",
    "🏴󠁧󠁢󠁥󠁮󠁧󠁿","🏴󠁧󠁢󠁳󠁣󠁴󠁿","🏴󠁧󠁢󠁷󠁬󠁳󠁿",
  ]},
];
export const EMOJI_REACTIONS = ["👍","💪","🔥","❤️","😂","🎯","👏","🤯"];

// SVG icon paths for each emoji category tab (same order as EMOJI_CATEGORIES)
export const EMOJI_CAT_ICONS = [
  // Smileys & People — smiley face
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9"/><path d="M8.5 14s1 2 3.5 2 3.5-2 3.5-2"/><circle cx="9.5" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="10" r="1" fill="currentColor" stroke="none"/>
  </svg>`,
  // Animals & Nature — paw print
  `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
    <ellipse cx="6" cy="7.5" rx="2" ry="2.8"/>
    <ellipse cx="11" cy="5" rx="2" ry="2.8"/>
    <ellipse cx="16" cy="5" rx="2" ry="2.8"/>
    <ellipse cx="20.5" cy="7.5" rx="2" ry="2.8"/>
    <path d="M13.5 10.5c-2.5-1.5-6.5-.5-7.5 3s1 6 3.5 7.5c1 .6 2 .5 3 0 .5-.3 1-.3 1.5 0 1 .5 2 .6 3 0 2.5-1.5 4.5-4.5 3.5-7.5s-4.5-4.5-7-3z"/>
  </svg>`,
  // Food & Drink — fork & knife
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 2v7c0 1.7 1.3 3 3 3s3-1.3 3-3V2"/><path d="M6 2v20"/><path d="M21 2v20"/><path d="M21 7c0-2.8-2-5-2-5v9h4V2s-2 2.2-2 5z"/>
  </svg>`,
  // Activity — trophy
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2h12v10a6 6 0 0 1-12 0V2z"/><path d="M6 7H3a2 2 0 0 0 0 4h3"/><path d="M18 7h3a2 2 0 0 1 0 4h-3"/><path d="M9 22h6"/><path d="M12 17v5"/>
  </svg>`,
  // Travel & Places — airplane
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17.8 19.2L16 11l3.5-3.5A2 2 0 0 0 17 4.5L13.5 8 5 6l-1.5 1.5 7 3.5L8 13H5l-1 2 4 1 1 4 2-1V16l3.5-2.5 3.5 7L17.8 19.2z"/>
  </svg>`,
  // Objects — light bulb
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2a7 7 0 0 1 7 7c0 2.4-1.2 4.5-3 5.7V17H8v-2.3A7 7 0 0 1 5 9a7 7 0 0 1 7-7z"/><path d="M9 21h6"/><path d="M10 17v4"/><path d="M14 17v4"/>
  </svg>`,
  // Symbols — heart
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>
  </svg>`,
  // Flags — flag
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>
  </svg>`,
];

// Searchable name index — [emoji, "space separated search terms"]
// Covers the most commonly searched emoji names
export const EMOJI_NAMES = [
  ["😀","grinning face happy smile"],["😃","big smile happy"],["😄","grin smile happy"],["😁","beaming smile grin"],["😆","laughing grinning squinting"],["😅","sweat smile nervous laugh"],["🤣","rolling floor laughing rofl"],["😂","tears joy laugh crying"],["🙂","slightly smiling face"],["🙃","upside down face silly"],["🫠","melting face dissolve"],["😉","winking face"],["😊","blush smile happy"],["😇","angel halo innocent"],["🥰","smiling hearts love"],["😍","heart eyes love"],["🤩","star struck excited"],["😘","kiss face love"],["😗","kissing face"],["😚","kissing closed eyes"],["😙","kissing smiling eyes"],["🥲","smiling tear happy cry"],["😋","yum face tongue"],["😛","tongue face"],["😜","winking tongue face"],["🤪","zany crazy face"],["😝","squinting tongue"],["🤑","money mouth face"],["🤗","hugging face"],["🤔","thinking face"],["🫡","saluting face"],["🤫","shushing quiet"],["🤐","zipper mouth sealed"],["😐","neutral face"],["😑","expressionless face"],["😶","no mouth face"],["😶‍🌫️","face clouds"],["😏","smirking face"],["😒","unamused face"],["🙄","eye roll face"],["😬","grimacing face"],["🤥","lying face pinocchio"],["😌","relieved face"],["😔","pensive sad"],["😪","sleepy face"],["🤤","drooling face"],["😴","sleeping face zzz"],["🥱","yawning face tired"],["😷","mask sick medical"],["🤒","thermometer sick"],["🤕","head bandage hurt"],["🤢","nauseated face sick"],["🤧","sneezing face sick"],["🥵","hot face overheated"],["🥶","cold face frozen"],["🥴","woozy face drunk dizzy"],["😵","dizzy face"],["😵‍💫","spiral eyes dizzy"],["🤯","exploding head mind blown"],["🤠","cowboy hat face"],["🥳","party hat face celebrate"],["🥸","disguise face"],["😎","sunglasses cool"],["🤓","nerd glasses"],["🧐","monocle curious"],["😕","confused face"],["🫤","diagonal mouth"],["😟","worried face"],["🙁","slightly frowning"],["☹️","frowning face sad"],["😮","open mouth surprised"],["😯","hushed face surprised"],["😲","astonished face"],["😳","flushed face embarrassed"],["🥺","pleading face puppy eyes"],["🥹","holding back tears"],["😦","frowning open mouth"],["😧","anguished face"],["😨","fearful afraid scared"],["😰","anxious sweat nervous"],["😥","sad relieved"],["😢","crying face tear sad"],["😭","loudly crying sob"],["😱","screaming fear scared"],["😖","confounded face"],["😣","persevering face"],["😞","disappointed face sad"],["😓","downcast sweat"],["😩","weary face tired"],["😫","tired face exhausted"],["😤","steam nose angry"],["😠","angry face"],["😡","red angry face"],["🤬","swearing symbols face"],["😈","devil smile"],["👿","angry devil"],["💀","skull death"],["☠️","skull crossbones pirate"],["💩","poop brown"],["🤡","clown face"],["👹","ogre monster"],["👺","goblin red demon"],["👻","ghost boo"],["👽","alien extraterrestrial"],["👾","alien monster space"],["🤖","robot"],
  ["👋","wave hand hello goodbye"],["🤚","raised back hand"],["🖐️","hand spread fingers"],["✋","raised hand stop"],["🖖","vulcan salute spock"],["👌","ok hand"],["🤌","pinched fingers italian"],["🤏","pinching hand small"],["✌️","peace victory fingers"],["🤞","crossed fingers luck"],["🫰","hand index heart"],["🤟","love you gesture"],["🤘","sign horns rock metal"],["🤙","call me hang loose"],["👈","backhand left point"],["👉","backhand right point"],["👆","backhand up point"],["🖕","middle finger rude"],["👇","backhand down point"],["☝️","index up"],["🫵","point you"],["👍","thumbs up like good"],["👎","thumbs down dislike bad"],["✊","raised fist"],["👊","oncoming fist punch"],["🤛","left facing fist bump"],["🤜","right facing fist bump"],["👏","clapping hands applause"],["🫶","heart hands love"],["🙌","raising hands celebrate"],["👐","open hands"],["🤲","palms up together"],["🤝","handshake"],["🙏","folded hands pray thanks"],["✍️","writing hand"],["💅","nail polish"],["🤳","selfie"],["💪","flexed bicep strong muscle"],["🦾","mechanical arm"],["🦵","leg kick"],["🦶","foot"],["👂","ear listen"],["👃","nose smell"],["🧠","brain mind smart"],["👀","eyes look see"],["👅","tongue taste"],["👄","mouth lips"],["🫦","biting lip"],
  ["❤️","red heart love"],["🧡","orange heart"],["💛","yellow heart"],["💚","green heart"],["💙","blue heart"],["🩵","light blue heart"],["💜","purple heart"],["🖤","black heart"],["🩶","grey heart"],["🤍","white heart"],["🤎","brown heart"],["💔","broken heart"],["❤️‍🔥","heart on fire love"],["❤️‍🩹","mending heart healing"],["💕","two hearts"],["💞","revolving hearts"],["💓","beating heart"],["💗","growing heart"],["💖","sparkling heart"],["💘","heart arrow"],["💝","heart ribbon"],["💟","heart decoration"],
  ["🐶","dog puppy"],["🐱","cat kitten"],["🐭","mouse"],["🐹","hamster"],["🐰","rabbit bunny"],["🦊","fox"],["🐻","bear"],["🐼","panda"],["🐨","koala"],["🐯","tiger"],["🦁","lion"],["🐮","cow"],["🐷","pig"],["🐸","frog"],["🐵","monkey"],["🙈","see no evil monkey"],["🙉","hear no evil monkey"],["🙊","speak no evil monkey"],["🐔","chicken"],["🐧","penguin"],["🐦","bird"],["🦆","duck"],["🦅","eagle"],["🦉","owl"],["🦇","bat"],["🐺","wolf"],["🐗","boar pig wild"],["🐴","horse"],["🦄","unicorn"],["🐝","bee honeybee"],["🦋","butterfly"],["🐌","snail"],["🐞","ladybug lady beetle"],["🐜","ant"],["🦟","mosquito"],["🦗","cricket"],["🦂","scorpion"],["🐢","turtle"],["🐍","snake"],["🦎","lizard"],["🦕","sauropod dinosaur"],["🦖","t-rex dinosaur"],["🐙","octopus"],["🦑","squid"],["🦐","shrimp"],["🦞","lobster"],["🦀","crab"],["🐡","blowfish"],["🐠","tropical fish"],["🐟","fish"],["🐬","dolphin"],["🐳","whale"],["🦈","shark"],["🐊","crocodile"],["🐘","elephant"],["🦛","hippo hippopotamus"],["🦏","rhinoceros"],["🐪","camel"],["🦒","giraffe"],["🦘","kangaroo"],["🦬","bison buffalo"],["🐄","cow"],["🐎","horse racing"],["🐑","sheep"],["🐐","goat"],["🦌","deer"],["🐕","dog"],["🐩","poodle"],["🐈","cat"],["🐓","rooster"],["🦃","turkey"],["🦜","parrot"],["🕊️","dove peace"],["🐇","rabbit"],["🦔","hedgehog"],["🌵","cactus"],["🌲","evergreen tree"],["🌳","deciduous tree"],["🌴","palm tree"],["🌱","seedling plant"],["🌿","herb leaf"],["🍀","four leaf clover luck"],["🍃","leaves wind"],["🍂","fallen leaf autumn"],["🍁","maple leaf autumn"],["🍄","mushroom"],["🌾","sheaf rice wheat"],["💐","bouquet flowers"],["🌷","tulip flower"],["🌹","rose flower"],["🥀","wilted flower"],["🌺","hibiscus flower"],["🌸","cherry blossom flower"],["🌼","blossom daisy flower"],["🌻","sunflower"],["🌞","sun with face"],["🌙","crescent moon"],["⭐","star"],["🔥","fire flame hot"],["💧","droplet water"],["🌊","wave water ocean"],
  ["🍏","green apple"],["🍎","red apple"],["🍐","pear"],["🍊","tangerine orange"],["🍋","lemon"],["🍌","banana"],["🍉","watermelon"],["🍇","grapes"],["🍓","strawberry"],["🫐","blueberry"],["🍒","cherries"],["🍑","peach"],["🥭","mango"],["🍍","pineapple"],["🥥","coconut"],["🥝","kiwi"],["🍅","tomato"],["🍆","eggplant aubergine"],["🥑","avocado"],["🥦","broccoli"],["🥬","leafy greens"],["🥒","cucumber"],["🌶️","hot pepper chili"],["🧄","garlic"],["🧅","onion"],["🥔","potato"],["🍠","roasted sweet potato"],["🥐","croissant"],["🍞","bread"],["🥖","baguette"],["🧀","cheese"],["🥚","egg"],["🍳","cooking fried egg"],["🧈","butter"],["🥞","pancakes"],["🧇","waffle"],["🥓","bacon"],["🥩","meat steak"],["🍗","poultry leg chicken"],["🍖","meat bone"],["🌭","hot dog"],["🍔","burger hamburger"],["🍟","fries"],["🍕","pizza"],["🥙","stuffed flatbread"],["🌮","taco"],["🌯","burrito wrap"],["🥗","salad"],["🍝","spaghetti pasta"],["🍜","noodles ramen"],["🍛","curry rice"],["🍣","sushi"],["🥟","dumpling"],["🍔","burger"],["🧁","cupcake"],["🍰","cake slice"],["🎂","birthday cake"],["🍭","lollipop candy"],["🍬","candy"],["🍫","chocolate"],["🍩","donut doughnut"],["🍪","cookie"],["☕","coffee hot"],["🍵","tea hot"],["🍺","beer"],["🍻","beers clinking"],["🥂","champagne glasses"],["🍷","wine"],["🍸","cocktail"],["🍹","tropical drink"],["🍾","champagne bottle"],["🧊","ice cube"],
  ["⚽","soccer football"],["🏀","basketball"],["🏈","american football"],["⚾","baseball"],["🥎","softball"],["🎾","tennis"],["🏐","volleyball"],["🏉","rugby football"],["🎱","billiards pool 8ball"],["🏓","ping pong table tennis"],["🏸","badminton"],["🥊","boxing glove"],["🥋","martial arts"],["🎯","bullseye target dart"],["⛳","golf flag"],["🎮","video game controller"],["🎲","dice game"],["🏆","trophy winner"],["🥇","gold medal first"],["🥈","silver medal second"],["🥉","bronze medal third"],["🎸","guitar"],["🎹","piano keyboard"],["🎺","trumpet"],["🎻","violin"],["🥁","drums"],["🎷","saxophone"],["🎤","microphone"],["🎧","headphones"],["🎨","art palette"],["🎭","performing arts theater"],["🎬","clapper film"],["🎤","karaoke mic"],["🎡","ferris wheel"],["🎢","rollercoaster"],["🎠","carousel"],
  ["🚗","car automobile"],["🚕","taxi cab"],["🚙","suv car"],["🚌","bus"],["🚎","trolleybus"],["🏎️","racing car"],["🚓","police car"],["🚑","ambulance"],["🚒","fire engine truck"],["🚐","minibus"],["🛻","pickup truck"],["🚚","truck delivery"],["🚛","semi truck"],["🚜","tractor farm"],["🏍️","motorcycle motorbike"],["🛵","scooter moped"],["🚲","bicycle bike"],["🛴","kick scooter"],["✈️","airplane plane flight"],["🚀","rocket space"],["🛸","ufo flying saucer"],["🚁","helicopter"],["⛵","sailboat"],["🚢","ship cruise"],["🚂","train locomotive"],["🚇","metro subway"],["🚉","station train"],["🚊","tram"],["🏠","house home"],["🏢","office building"],["🏥","hospital"],["🏦","bank"],["🏨","hotel"],["🏪","convenience store"],["🏫","school"],["🏛️","classical building"],["🗼","tokyo tower"],["🗽","statue liberty"],["🌉","bridge night"],["🏔️","mountain snow"],["🌋","volcano"],["🏖️","beach"],["🏝️","island"],["🌅","sunrise"],["🌄","sunrise mountains"],
  ["💡","light bulb idea"],["🔦","flashlight torch"],["🕯️","candle"],["💻","laptop computer"],["📱","mobile phone"],["🖥️","desktop computer"],["⌨️","keyboard"],["🖱️","mouse computer"],["🖨️","printer"],["📷","camera photo"],["📸","camera flash"],["📹","video camera"],["🎥","movie camera"],["📺","television tv"],["📻","radio"],["📞","telephone call"],["☎️","phone telephone"],["📟","pager"],["🔋","battery"],["🔌","plug electric"],["💾","floppy disk"],["💿","cd disc"],["📀","dvd disc"],["📚","books stack"],["📖","open book read"],["📝","memo note write"],["✏️","pencil write"],["🖊️","pen write"],["📌","pushpin map"],["📍","round pushpin location"],["🔍","magnifying glass search"],["🔎","magnifying glass right"],["🔑","key lock"],["🗝️","key old"],["🔒","locked"],["🔓","unlocked"],["🔨","hammer"],["⚔️","crossed swords"],["🛡️","shield"],["🔧","wrench"],["🔩","nut bolt"],["⚙️","gear"],["🧲","magnet"],["💊","pill medicine"],["💉","syringe injection"],["🩺","stethoscope doctor"],["🔬","microscope science"],["🔭","telescope space"],["💰","money bag"],["💵","dollar banknote"],["💳","credit card"],["📈","chart increasing"],["📉","chart decreasing"],["📊","bar chart"],["📦","package box"],["📫","closed mailbox"],["📧","email"],["📬","open mailbox"],["📎","paperclip"],["✂️","scissors"],["🗑️","wastebasket trash"],
  ["🎉","party popper celebration"],["🎊","confetti celebration"],["🎈","balloon party"],["🎁","gift present wrapped"],["🎀","ribbon bow"],["🎆","fireworks"],["🎇","sparkler"],["✨","sparkles stars glitter"],["🧨","firecracker"],["🪄","magic wand"],["🎃","jack-o-lantern halloween pumpkin"],["🎄","christmas tree"],["🎋","tanabata tree"],["🎍","pine decoration"],["🎎","japanese dolls"],["🎑","moon viewing ceremony"],["🧧","red envelope"],["🏮","red lantern"],["🎐","wind chime"],["🪅","pinata"],
  ["🏁","chequered flag race"],["🚩","triangular flag"],["🎌","crossed flags japan"],["🏴","black flag"],["🏳️","white flag"],["🏳️‍🌈","rainbow flag pride"],["🏳️‍⚧️","transgender flag"],["🏴‍☠️","pirate flag jolly roger"],["🇺🇸","us usa america flag"],["🇬🇧","uk britain england flag"],["🇨🇦","canada flag"],["🇦🇺","australia flag"],["🇫🇷","france french flag"],["🇩🇪","germany german flag"],["🇮🇹","italy italian flag"],["🇯🇵","japan japanese flag"],["🇰🇷","korea korean flag"],["🇨🇳","china chinese flag"],["🇧🇷","brazil flag"],["🇮🇳","india flag"],["🇲🇽","mexico flag"],["🇷🇺","russia flag"],["🇪🇸","spain spanish flag"],["🇵🇹","portugal flag"],["🇸🇦","saudi arabia flag"],["🇮🇱","israel flag"],["🇺🇦","ukraine flag"],["🇵🇱","poland flag"],["🇿🇦","south africa flag"],["🇳🇬","nigeria flag"],["🇵🇭","philippines flag"],["🇮🇩","indonesia flag"],["🇵🇰","pakistan flag"],["🇧🇩","bangladesh flag"],["🇻🇳","vietnam flag"],["🇹🇷","turkey flag"],["🇪🇬","egypt flag"],["🇦🇷","argentina flag"],["🇨🇱","chile flag"],["🇨🇴","colombia flag"],["🇳🇿","new zealand flag"],["🇮🇪","ireland flag"],["🇸🇪","sweden flag"],["🇳🇴","norway flag"],["🇫🇮","finland flag"],["🇩🇰","denmark flag"],["🇨🇭","switzerland flag"],["🇦🇹","austria flag"],["🇧🇪","belgium flag"],["🇳🇱","netherlands flag"],["🇬🇷","greece flag"],["🇵🇱","poland flag"],["🇨🇿","czech republic flag"],["🇭🇺","hungary flag"],["🇷🇴","romania flag"],["🇧🇬","bulgaria flag"],["🇭🇷","croatia flag"],["🇸🇰","slovakia flag"],["🇸🇮","slovenia flag"],["🇱🇹","lithuania flag"],["🇱🇻","latvia flag"],["🇪🇪","estonia flag"],["🏴󠁧󠁢󠁥󠁮󠁧󠁿","england flag"],["🏴󠁧󠁢󠁳󠁣󠁴󠁿","scotland flag"],["🏴󠁧󠁢󠁷󠁬󠁳󠁿","wales flag"],
];
