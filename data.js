// Pubs, in the default route order. Coordinates from OpenStreetMap (Nominatim).
export const PUBS = [
  { id: 'coughlans',   name: "Coughlan's",        street: 'Douglas Street',    lat: 51.892528, lng: -8.468392 },
  { id: 'fionnbarra',  name: 'Fionnbarra',        street: 'Douglas Street',    lat: 51.893649, lng: -8.470912 },
  { id: 'callanans',   name: "Callanan's",        street: "George's Quay",     lat: 51.895474, lng: -8.472318 },
  { id: 'elfenix',     name: 'El Fenix',          street: 'Union Quay',        lat: 51.896958, lng: -8.466714 },
  { id: 'poorrelation',name: 'The Poor Relation', street: 'Parnell Place',     lat: 51.898224, lng: -8.467580 },
  { id: 'danlowreys',  name: "Dan Lowrey's",      street: 'MacCurtain Street', lat: 51.901405, lng: -8.468301 },
  { id: 'sine',        name: 'Sin É',             street: 'Coburg Street',     lat: 51.901720, lng: -8.471090 },
  { id: 'bierhaus',    name: 'Bierhaus',          street: "Pope's Quay",       lat: 51.901552, lng: -8.476619 },
  { id: 'roundy',      name: 'The Roundy',        street: 'Castle Street',     lat: 51.898781, lng: -8.476201 },
  { id: 'muttonlane',  name: 'Mutton Lane Inn',   street: 'Mutton Lane',       lat: 51.898035, lng: -8.473953 },
  { id: 'oval',        name: 'The Oval',          street: 'South Main Street', lat: 51.896806, lng: -8.476593 },
  { id: 'impala',      name: 'The Impala',        street: 'Liberty Street',    lat: 51.898230, lng: -8.477903 },
];

export const MUST_HAVE = new Set(['coughlans', 'callanans', 'elfenix', 'poorrelation', 'sine', 'danlowreys']);

// fit: where a rule has to go when rules are assigned.
//   'late'  = the last slot before "no rules"
//   'early' = the first half of the night
export const RULES = [
  { id: 1,  name: 'Wrong hand',        text: 'Drink with your non-dominant hand only.', easy: true },
  { id: 2,  name: 'No pointing',       text: 'No pointing at anyone or anything.', easy: true },
  { id: 3,  name: 'No sitting',        text: 'Standing only. Sit down and you pay.' },
  { id: 4,  name: 'The chalice',       text: 'Your drink stays raised in a toast. Lower it only to drink.' },
  { id: 5,  name: 'Penguin',           text: 'Waddle like a penguin the whole walk to this pub.' },
  { id: 6,  name: 'Pinky out',         text: 'Pinky out on every sip.' },
  { id: 7,  name: 'No first names',    text: 'Surnames or nicknames only.', easy: true },
  { id: 8,  name: 'No swearing',       text: 'Not one word.', easy: true },
  { id: 9,  name: 'Accent pub',        text: 'Everyone talks in one accent (group picks: Aussie, Yank, Kerry...).' },
  { id: 10, name: 'Silent pub',        text: 'No talking. Order by pointing and charades.', fit: 'early' },
  { id: 11, name: 'Banned words',      text: 'No saying "drink", "pint" or "pub".' },
  { id: 12, name: 'Strangers only',    text: 'You can only talk to people who are not in the group.' },
  { id: 13, name: 'Compliments only',  text: 'Everything you say has to be a compliment.' },
  { id: 14, name: 'Shot pub',          text: 'A shot at the bar, then move on.', easy: true },
  { id: 15, name: 'Stranger selfie',   text: 'Get a selfie with a stranger before you leave.', easy: true },
  { id: 16, name: 'Never Have I Ever', text: 'One full round as a group.' },
  { id: 17, name: 'Dance pub',         text: 'Everyone dances. No exceptions.', fit: 'late' },
  { id: 18, name: 'Carol request',     text: 'Get a stranger to sing a line of a Christmas song.' },
  { id: 19, name: 'Clothes swap',      text: 'Swap one item (hat, jumper, scarf) with someone in the group.' },
  { id: 20, name: 'Staff sign-off',    text: 'Get the bar staff to sign a receipt or beer mat for the group.' },
  { id: 21, name: 'Dare from the hat', text: 'Everyone draws a dare. Do it or pay.' },
  { id: 22, name: 'Same drink',        text: 'Everyone orders the same drink.', easy: true },
  { id: 23, name: 'Toast pub',         text: 'Everyone gives a toast before anyone drinks.' },
  // fixed, not voted
  { id: 24, name: 'Jumper check',      text: 'No Christmas jumper? Penalty on arrival.', fixed: 'first' },
  { id: 25, name: 'No rules',          text: 'Sláinte. You made it.', fixed: 'last' },
];

export const VOTE_MAX = 10;

// Fills the gaps when fewer than 10 rules get votes, in this order.
export const RECOMMENDED = [1, 7, 2, 14, 9, 22, 15, 3, 16, 17];

export const PENALTY_TEXT = 'Penalty = one big gulp (on softs: 10 squats).';
