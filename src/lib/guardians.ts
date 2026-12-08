import type { Side } from './campaign.ts';

export interface Guardian {
  key: string;
  name: string;
  portrait: string;
}

export const BOSS = 'boss';

/** A mini-guardian guards one of the opponent's mistakes: the move `uci` from position `from`. */
export const mistakeKey = (from: string, uci: string) => `${uci}@${from}`;

export function parseMistake(key: string): { from: string; uci: string } | undefined {
  const at = key.indexOf('@');
  return at < 0 ? undefined : { uci: key.slice(0, at), from: key.slice(at + 1) };
}

export const fightLink = (opening: string, side: Side, key: string) => `/o/${opening}/spar?side=${side}&guardian=${encodeURIComponent(key)}&campaign`;

const realm = (side: Side) => (side === 'white' ? 'sea' : 'forest');

const BOSSES: Record<string, [sea: string, forest: string]> = {
  italian: ['Lucrezia the Lagoon Serpent', 'Lorenzo the Cypress Wolf'],
  'ruy-lopez': ['Don Rodrigo the Galleon Kraken', 'Inés the Cork Oak Hag'],
  scotch: ['Hamish the Loch Kelpie', 'Morag the Heather Bogle'],
  philidor: ['Marguerite the Pearl Siren', 'Baron Armand the Truffle Boar'],
  petrov: ['Grigori the Ice Walrus', 'Baba Agafya the Birch Witch'],
  vienna: ['Leopold the Danube Nixie', 'Franziska the Linden Lindworm'],
  'kings-gambit': ['King Cnut the Tide Defier', 'King Oberon the Bramble Crown'],
  sicilian: ['Cariddi the Whirlpool Maw', 'Don Calogero the Etna Salamander'],
  alapin: ['Semyon the Amber Eel', 'Gediminas the Iron Wolf'],
  'smith-morra': ['Jebediah the Bayou Gator', 'Dolores the Mesquite Chupacabra'],
  'closed-sicilian': ['Scilla the Six-Headed', 'Nonna Rosalia the Lemon Grove Strega'],
  'grand-prix': ['Nigel the Wake Shark', 'Damon the Black Shuck'],
  french: ['Mélusine the Fountain Serpent', 'The Beast of Gévaudan'],
  'caro-kann': ['Horatio the Barnacle Knight', 'Markus the Moss Troll'],
  scandinavian: ['Sigrid the Kraken', 'Ulfhild the Mountain Troll'],
  pirc: ['Vesna the Adriatic Merrow', 'Zlatorog the Golden Horn'],
  alekhine: ['Tsar Morskoy the Sea King', 'Koschei the Deathless'],
  'queens-gambit': ['Queen Isolde the Coral Wyrm', 'Queen Titania the Thorned Fae'],
  slav: ['Vodyanoy the Millpond Lord', 'Leshy the Forest Lord'],
  london: ['Father Thames the River Wyrm', 'Spring-Heeled Jack'],
  'london-indian': ['Bertie the Docklands Naga', 'Priya the Kew Rakshasi'],
  'kings-indian': ['Raja Vikram the Makara', 'Rani Padma the Tigress'],
  grunfeld: ['Ernst the Danube Hydra', 'Gretl the Tatzelwurm'],
  'nimzo-indian': ['Arvīds the Baltic Naga', 'Laima the Amber Naga'],
  catalan: ['Montse the Costa Brava Siren', 'The Drac of Montblanc'],
  dutch: ['Van der Decken the Flying Dutchman', 'Joost the Bog Wight'],
  englund: ['Näcken the Fiddling Nix', 'Ingrid the Skogsrå'],
  english: ['Arthur the Lyonesse Kraken', 'Sir Henry the Green Knight'],
};

/** First names that suit each opening, for its mini-guardians. */
const GIVEN: Record<string, string[]> = {
  italian: [
    'Giulio', 'Bianca', 'Matteo', 'Chiara', 'Enzo', 'Francesca', 'Gianni', 'Lucia', 'Marco', 'Paola', 'Rocco', 'Sofia', 'Vittorio', 'Livia',
    'Alessandro', 'Beatrice', 'Cosimo', 'Donatella', 'Emilio', 'Fiorella', 'Giacomo', 'Ginevra', 'Leonardo', 'Isabella', 'Niccolò',
    'Ludovica', 'Raffaele', 'Ornella', 'Stefano', 'Simonetta', 'Tommaso', 'Valentina', 'Federico', 'Allegra', 'Massimo', 'Caterina',
    'Bruno', 'Giovanna', 'Dante', 'Piero', 'Annunziata', 'Fabrizio', 'Rosanna', 'Luigi', 'Teodora', 'Alberto', 'Elettra', 'Ugo', 'Marcella',
  ],
  'ruy-lopez': [
    'Diego', 'Carmen', 'Santiago', 'Pilar', 'Lope', 'Mercedes', 'Álvaro', 'Beatriz', 'Gonzalo', 'Elena', 'Fernando', 'Isabel', 'Alfonso',
    'Leonor', 'Sancho', 'Urraca', 'Pedro', 'Juana', 'Alonso', 'Teresa', 'Hernán', 'Ximena', 'Íñigo', 'Constanza', 'Miguel', 'Lucía',
    'Francisco', 'Catalina', 'Bartolomé', 'Guiomar', 'Martín', 'Blanca', 'Tomás', 'Aldonza', 'Vasco', 'Esperanza', 'Gaspar', 'Dolores',
    'Baltasar', 'Remedios', 'Esteban', 'Rocío', 'Ignacio', 'Consuelo', 'Jaime', 'Amparo', 'Joaquín', 'Paloma', 'Ramiro', 'Luis', 'Soledad',
    'Enrique', 'Inmaculada', 'Felipe', 'Marisol', 'Andrés', 'Begoña', 'Cristóbal', 'Macarena', 'Domingo', 'Marta', 'Eugenio', 'Nieves',
    'Salvador', 'Rosario', 'Vicente', 'Asunción', 'Emilio', 'Encarnación', 'Julio', 'Concepción', 'Raimundo', 'Covadonga',
  ],
  scotch: [
    'Angus', 'Fiona', 'Callum', 'Isla', 'Ewan', 'Kirsty', 'Duncan', 'Mairi', 'Fergus', 'Eilidh', 'Struan', 'Ailsa', 'Alasdair', 'Catriona',
    'Ruaridh', 'Morven', 'Lachlan', 'Seonaid', 'Murdo', 'Kirsteen',
  ],
  philidor: [
    'François', 'Amélie', 'Antoine', 'Céline', 'Étienne', 'Hélène', 'Jacques', 'Margot', 'Lucien', 'Odette', 'Gaston', 'Sylvie', 'Rémy',
    'Juliette', 'Louis', 'Pauline', 'Denis', 'Madeleine', 'Honoré', 'Victoire', 'Gaspard', 'Adélaïde', 'Bastien', 'Clémence', 'Florent',
    'Élodie', 'Théophile', 'Isaure', 'Guillaume', 'Anaïs', 'Mathurin', 'Geneviève', 'Benoît', 'Louise', 'Fabien', 'Angélique', 'Augustin',
    'Rosalie',
  ],
  petrov: [
    'Alexei', 'Katya', 'Dmitri', 'Lyudmila', 'Ivan', 'Natasha', 'Mikhail', 'Svetlana', 'Oleg', 'Tanya', 'Pavel', 'Vera', 'Yuri',
    'Vasily', 'Darya', 'Arseny', 'Yelena', 'Sergei', 'Marina', 'Andrei', 'Polina', 'Nikita', 'Ksenia', 'Arkady', 'Valentina', 'Gennady',
    'Larisa', 'Leonid', 'Nadezhda', 'Vladimir', 'Oksana', 'Igor', 'Tamara', 'Kirill', 'Yevgenia', 'Anatoly', 'Zinaida', 'Matvei', 'Alla',
    'Rodion', 'Inna', 'Timofei', 'Lidiya', 'Yaroslav', 'Klavdia', 'Gleb', 'Ulyana', 'Artyom', 'Varvara', 'Ekaterina', 'Ilya', 'Margarita',
    'Lev', 'Antonina', 'Bogdan', 'Snezhana', 'Valery', 'Yulia', 'Stanislav', 'Kira', 'Eduard', 'Alina', 'Ruslan', 'Vasilisa', 'Fedot',
    'Praskovya',
  ],
  vienna: [
    'Franz', 'Greta', 'Johann', 'Liesl', 'Maximilian', 'Sophie', 'Wolfgang', 'Anneliese', 'Ferdinand', 'Klara', 'Rudolf', 'Hedwig', 'Otto',
    'Josef', 'Theresia', 'Anton', 'Elisabeth', 'Friedrich', 'Gisela', 'Ignaz', 'Henriette', 'Karoline', 'Mathilde', 'Albrecht', 'Gabriele',
    'Engelbert', 'Hermine', 'Gustav', 'Adele', 'Egon', 'Berta', 'Hugo', 'Rosa', 'Alban', 'Frieda', 'Arnold', 'Anselm', 'Brigitte',
    'Florian', 'Charlotte', 'Konrad', 'Dorothea', 'Lorenz', 'Emilie', 'Matthias', 'Johanna', 'Viktor', 'Walburga', 'Kaspar', 'Margarethe',
    'Felix', 'Irmgard', 'Georg', 'Paula', 'Stefan', 'Wilhelmine', 'Benedikt', 'Katharina', 'Rainer', 'Agathe', 'Alfred', 'Rosalie',
  ],
  'kings-gambit': [
    'Edmund', 'Matilda', 'Richard', 'Eleanor', 'Harold', 'Edith', 'Stephen', 'Emma', 'Edgar', 'Æthelflæd', 'Alfred', 'Godiva', 'Offa',
    'Canute', 'Æthelred', 'Æthelstan', 'Æthelbert', 'Æthelwulf', 'Æthelbald', 'Æthelfrith', 'Æthelburh', 'Æthelthryth', 'Æthelgifu',
    'Ælfgifu', 'Ælfric', 'Ælfwine', 'Ælfweard', 'Ælfthryth', 'Ælfhild', 'Ælfflæd', 'Eadric', 'Eadwig', 'Eadred', 'Eadgyth', 'Eadburh',
    'Eanflæd', 'Eanfrith', 'Ealdgyth', 'Ealhswith', 'Ecgberht', 'Ecgfrith', 'Edwin', 'Edward', 'Oswald', 'Oswiu', 'Oswine', 'Osric',
    'Osburh', 'Penda', 'Rædwald', 'Sæberht', 'Seaxburh', 'Hild', 'Hereward', 'Godwin', 'Gytha', 'Leofric', 'Leofwine', 'Leofgyth',
    'Wulfstan', 'Wulfhere', 'Wulfhild', 'Wulfric', 'Wulfrun', 'Wynflæd', 'Cuthbert', 'Cuthburh', 'Cynewulf', 'Cyneburh', 'Cenwulf',
    'Ceolwulf', 'Ceolred', 'Cædmon', 'Cerdic', 'Ceawlin', 'Beornwulf', 'Beorhtric', 'Byrhtnoth', 'Byrhtferth', 'Aldhelm', 'Alcuin', 'Bede',
    'Botolph', 'Dunstan', 'Frideswide', 'Mildred', 'Mildburh', 'Werburgh', 'Withburga', 'Eormenhild', 'Ine', 'Ida', 'Ælle', 'Hengist',
    'Horsa', 'Siward', 'Tostig', 'Gyrth', 'Morcar', 'Swein', 'Harthacnut', 'Thorkell', 'Estrid', 'Gunhild', 'William', 'Robert', 'Henry',
    'Geoffrey', 'Hugh', 'Ralph', 'Roger', 'Walter', 'Gilbert', 'Simon', 'Piers', 'Baldwin', 'Odo', 'Lanfranc', 'Anselm', 'Ranulf',
    'Waleran', 'Fulk', 'Eustace', 'Reginald', 'Humphrey', 'Guy', 'Bertram', 'Aymer', 'Thomas', 'Nicholas', 'John', 'Isabella', 'Joan',
    'Margery', 'Alys', 'Cecily', 'Philippa', 'Blanche', 'Constance', 'Juliana', 'Rohese', 'Avice', 'Hawise', 'Maud', 'Agnes', 'Petronilla',
    'Adeliza', 'Sibyl', 'Ela', 'Isolda', 'Amice', 'Basilia', 'Christiana', 'Ermengarde', 'Lettice', 'Mabel', 'Muriel', 'Sabina',
  ],
  sicilian: [
    'Salvatore', 'Rosalia', 'Pasquale', 'Concetta', 'Santo', 'Agata', 'Turi', 'Carmela', 'Gaetano', 'Nunzia', 'Ignazio', 'Rosaria', 'Vito',
    'Lucia',
  ],
  alapin: ['Moshe', 'Rivka', 'Yakov', 'Esther', 'Leib', 'Malka', 'Hirsh', 'Dvora', 'Gedalia', 'Sima', 'Zelig', 'Feiga', 'Shmuel', 'Vytautas'],
  'smith-morra': [
    'Waylon', 'Tammy', 'Earl', 'Lurleen', 'Buck', 'Clementine', 'Wyatt', 'Loretta', 'Hank', 'Darlene', 'Travis', 'Pierre', 'Cody',
    'Amos',
  ],
  'closed-sicilian': [
    'Nino', 'Pina', 'Totò', 'Melina', 'Corrado', 'Graziella', 'Pippo', 'Assunta', 'Baldassare', 'Filippa', 'Orazio', 'Serafina', 'Tano',
    'Venera',
  ],
  'grand-prix': [
    'Hazel', 'Brenda', 'Jackie', 'Sheila', 'Graham', 'Wendy', 'Stirling', 'Pauline', 'Clive', 'Maureen', 'Trevor', 'Derek', 'Keith',
    'Janice', 'Barry', 'Lorraine', 'Colin', 'Denise', 'Malcolm', 'Glenys', 'Roger', 'Beverley', 'Neville', 'Carol',
  ],
  french: [
    'Jeanne', 'Pierre', 'Brigitte', 'Marcel', 'Colette', 'Henri', 'Mireille', 'Laurent', 'Josette', 'Thierry', 'Simone', 'Didier', 'Yvette',
    'Gérard',
  ],
  'caro-kann': [
    'Septimus', 'Ottilie', 'Marcus', 'Gisela', 'Barnaby', 'Ulrike', 'Percival', 'Hannelore', 'Cuthbert', 'Brunhilde', 'Algernon', 'Waltraud',
    'Ambrose', 'Rupert',
  ],
  scandinavian: [
    'Ingeborg', 'Bjørn', 'Astrid', 'Leif', 'Ragnhild', 'Torvald', 'Solveig', 'Halvard', 'Gunnhild', 'Eirik', 'Freya', 'Ulf', 'Tove', 'Sven',
  ],
  pirc: ['Vasja', 'Mateja', 'Janez', 'Mojca', 'Primož', 'Špela', 'Matjaž', 'Nataša', 'Rok', 'Urška', 'Tadej', 'Petra', 'Žiga', 'Maja'],
  alekhine: [
    'Alexander', 'Anastasia', 'Boris', 'Galina', 'Fyodor', 'Irina', 'Konstantin', 'Ludmila', 'Nikolai', 'Olga', 'Pyotr', 'Raisa', 'Stepan',
    'Zoya',
  ],
  'queens-gambit': [
    'Elizabeth', 'Victoria', 'Anne', 'Mary', 'Catherine', 'Charlotte', 'Adelaide', 'Caroline', 'Margaret', 'Philippa', 'Alexandra', 'Jane',
    'Isabella', 'Berengaria', 'Eleanor', 'Matilda', 'Edith', 'Emma', 'Joan', 'Henrietta', 'Sophia', 'Augusta', 'Louisa', 'Amelia',
    'Boudica', 'Cartimandua', 'Zenobia', 'Theodora', 'Christina', 'Juana', 'Marguerite', 'Josephine', 'Eugénie', 'Wilhelmina', 'Juliana',
    'Beatrix', 'Margrethe', 'Tamar', 'Olga', 'Nefertiti', 'Hatshepsut', 'Cleopatra', 'Dido', 'Sheba', 'Esther', 'Guinevere', 'Jadwiga',
    'Blanche', 'Constance', 'Marie', 'Ranavalona', 'Liliʻuokalani', 'Nzinga', 'Lakshmibai', 'Seondeok', 'Suiko', 'Salote', 'Mathilde',
  ],
  slav: [
    'Bohdan', 'Zdenka', 'Mirko', 'Ljuba', 'Radomir', 'Vlasta', 'Branko', 'Desislava', 'Svetozar', 'Milena', 'Dobromir', 'Jarmila',
    'Stanislav', 'Bogna', 'Dragan', 'Jelena', 'Vojtěch', 'Milada', 'Kazimierz', 'Wanda', 'Borislav', 'Zorica', 'Lubomír', 'Dobrava',
    'Ratimir', 'Danica', 'Jaroslav', 'Vratislav', 'Bogumiła', 'Zvonimir', 'Radka', 'Ludmila',
  ],
  london: ['Alfie', 'Doris', 'Bert', 'Ethel', 'Fred', 'Gladys', 'Harry', 'Ivy', 'Lenny', 'Maud', 'Reg', 'Vi', 'Sid', 'Wilf'],
  'london-indian': ['Ravi', 'Sunita', 'Arjun', 'Meera', 'Dev', 'Anjali', 'Nikhil', 'Pooja', 'Sanjay', 'Kiran', 'Vikesh', 'Leela', 'Amit', 'Rupa'],
  'kings-indian': [
    'Arun', 'Devika', 'Ashok', 'Indira', 'Chandra', 'Kavita', 'Hari', 'Nalini', 'Madhav', 'Savitri', 'Prakash', 'Yamini', 'Rajendra',
    'Uday',
  ],
  grunfeld: ['Poldi', 'Kathi', 'Alois', 'Hilde', 'Karl', 'Mitzi', 'Sepp', 'Resi', 'Toni', 'Vroni', 'Ludwig', 'Elfriede', 'Hansi', 'Zenzi'],
  'nimzo-indian': [
    'Aron', 'Jānis', 'Ilze', 'Kārlis', 'Ieva', 'Valdis', 'Inga', 'Rohan', 'Asha', 'Vivek', 'Gita', 'Ravindra', 'Usha', 'Andris', 'Baiba',
    'Edgars', 'Dace', 'Gunārs', 'Zane', 'Māris', 'Sarmīte', 'Ojārs', 'Liene', 'Raimonds', 'Velta', 'Uldis', 'Rasma', 'Imants', 'Daina',
    'Krišjānis', 'Aija', 'Biruta', 'Indulis', 'Līga', 'Anand', 'Lalita', 'Girish', 'Shobha', 'Harish', 'Revathi', 'Mohan', 'Kamala',
    'Suresh', 'Padmini', 'Venkat', 'Radha', 'Naveen', 'Shanti', 'Prem', 'Sarala', 'Ajay', 'Bhavna', 'Kishore', 'Divya', 'Tejas', 'Malini',
    'Dhruv', 'Nirmala',
  ],
  catalan: ['Jordi', 'Carme', 'Pau', 'Núria', 'Oriol', 'Mercè', 'Quim', 'Laia', 'Arnau', 'Roser', 'Xavier', 'Neus', 'Albert', 'Meritxell'],
  dutch: ['Maarten', 'Griet', 'Pieter', 'Anneke', 'Bram', 'Femke', 'Cornelis', 'Lotte', 'Dirk', 'Saskia', 'Hendrik', 'Marieke', 'Klaas', 'Wilhelmina'],
  englund: [
    'Fritz', 'Lars', 'Britta', 'Gösta', 'Karin', 'Nils', 'Elsa', 'Sten', 'Majken', 'Olle', 'Agneta', 'Torsten', 'Signe', 'Gunnar',
    'Birgitta', 'Åke', 'Ulla', 'Bengt', 'Margit', 'Sixten', 'Inger', 'Folke', 'Märta', 'Ragnar', 'Barbro',
  ],
  english: [
    'Albert', 'Alice', 'Frederick', 'Harriet', 'Edward', 'Florence', 'George', 'Agnes', 'William', 'Beatrice', 'Charles', 'Matilda', 'Thomas',
    'Walter',
  ],
};

const KINDS: Record<'sea' | 'forest', [id: string, name: string][]> = {
  sea: [['eel', 'Conger'], ['crab', 'Crab'], ['squid', 'Squid'], ['anglerfish', 'Anglerfish'], ['moray', 'Moray'], ['jellyfish', 'Jellyfish'],
    ['urchin', 'Urchin'], ['barracuda', 'Barracuda'], ['octopus', 'Octopus'], ['stingray', 'Stingray'], ['lobster', 'Lobster'], ['hag', 'Sea Hag']],
  forest: [['wolf', 'Wolf'], ['boar', 'Boar'], ['badger', 'Badger'], ['adder', 'Adder'], ['spider', 'Spider'], ['raven', 'Raven'],
    ['wildcat', 'Wildcat'], ['toad', 'Toad'], ['weasel', 'Weasel'], ['beetle', 'Stag Beetle'], ['owl', 'Owl'], ['imp', 'Bog Imp']],
};

export function boss(opening: string, side: Side): Guardian {
  const names = BOSSES[opening];
  return { key: BOSS, name: names ? names[side === 'white' ? 0 : 1] : 'The Guardian', portrait: `/theme/guardians/${realm(side)}-${opening}.webp` };
}

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** A name and portrait for each of an opening's mini-guardians, the same each time for the same mistakes, each with its own first name while the opening has enough. */
export function miniGuardians(opening: string, side: Side, keys: string[]): Map<string, Guardian> {
  const given = GIVEN[opening] ?? GIVEN.english;
  const kinds = KINDS[realm(side)];
  const sorted = [...new Set(keys)].sort();
  const ownNames = sorted.length <= given.length;
  const size = ownNames ? given.length : given.length * kinds.length;
  const taken = new Set<number>();
  const out = new Map<string, Guardian>();
  for (const key of sorted) {
    const h = hash(key);
    let at = h % size;
    while (taken.has(at) && taken.size < size) at = (at + 1) % size;
    taken.add(at);
    const [kind, kindName] = kinds[(ownNames ? h >>> 16 : Math.floor(at / given.length)) % kinds.length];
    out.set(key, { key, name: `${given[at % given.length]} the ${kindName}`, portrait: `/theme/guardians/kind-${realm(side)}-${kind}.webp` });
  }
  return out;
}
