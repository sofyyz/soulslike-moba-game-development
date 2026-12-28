export type WeaponKind =
  | "sword" | "greatsword" | "swordshield" | "daggers" | "spear" | "scythe" | "axe"
  | "hammer" | "bow" | "tome" | "bell" | "coffin" | "lantern" | "sickle" | "fists" | "claws";

export type ArmorKind = "light" | "medium" | "heavy";
export type FlaskKind = "heal" | "fire" | "blood";
export type HeroId =
  | "morvein" | "greta" | "kastian" | "ord" | "bran"
  | "ilva" | "osip" | "faceless" | "garret" | "nessa";

export interface AttackDef {
  wind: number; active: number; rec: number;
  dmg: number; poise: number; stam: number;
  range: number; arc: number; lunge: number;
}

export interface WeaponStyle {
  name: string;
  light: AttackDef[];
  heavy: AttackDef;
  turn: number; // turn speed multiplier
  move: number; // movement multiplier
  twoHanded: boolean;
  metal: boolean;
}

const A = (wind: number, active: number, rec: number, dmg: number, poise: number, stam: number, range: number, arc: number, lunge: number): AttackDef =>
  ({ wind, active, rec, dmg, poise, stam, range, arc, lunge });

export const STYLES: Record<WeaponKind, WeaponStyle> = {
  sword: { name: "Меч", turn: 1, move: 1, twoHanded: false, metal: true,
    light: [A(.24, .13, .3, 52, 14, 14, 2.7, 2.0, 2.6), A(.2, .13, .3, 55, 15, 14, 2.7, 2.0, 2.6), A(.3, .15, .46, 76, 26, 18, 2.9, 2.6, 4)],
    heavy: A(.45, .16, .55, 130, 55, 30, 3.1, 2.2, 6) },
  swordshield: { name: "Меч и щит", turn: .95, move: .95, twoHanded: false, metal: true,
    light: [A(.26, .13, .32, 46, 14, 13, 2.5, 1.9, 2.4), A(.24, .13, .34, 50, 15, 13, 2.5, 1.9, 2.4), A(.34, .14, .46, 68, 28, 17, 2.6, 1.8, 3.6)],
    heavy: A(.5, .16, .55, 115, 60, 28, 2.8, 1.8, 6) },
  greatsword: { name: "Двуручный меч", turn: .78, move: .92, twoHanded: true, metal: true,
    light: [A(.4, .17, .42, 84, 28, 20, 3.4, 2.7, 3), A(.36, .17, .44, 88, 30, 20, 3.4, 2.7, 3), A(.48, .18, .6, 118, 45, 26, 3.6, 1.4, 4.5)],
    heavy: A(.65, .2, .7, 195, 85, 38, 3.8, 1.8, 6) },
  hammer: { name: "Двуручный молот", turn: .62, move: .84, twoHanded: true, metal: true,
    light: [A(.5, .16, .52, 98, 46, 23, 3.1, 1.8, 2.4), A(.46, .16, .55, 104, 48, 23, 3.1, 2.4, 2.4), A(.6, .16, .7, 140, 65, 28, 3.2, 1.3, 3)],
    heavy: A(.8, .18, .8, 235, 120, 42, 3.5, 2.0, 5) },
  axe: { name: "Палаческий топор", turn: .74, move: .9, twoHanded: true, metal: true,
    light: [A(.42, .16, .44, 92, 34, 21, 3.1, 2.3, 3), A(.4, .16, .46, 96, 36, 21, 3.1, 2.3, 3), A(.55, .17, .65, 130, 55, 27, 3.3, 1.5, 4)],
    heavy: A(.72, .18, .72, 215, 95, 40, 3.5, 2.0, 6) },
  daggers: { name: "Парные кинжалы", turn: 1.25, move: 1.1, twoHanded: false, metal: true,
    light: [A(.14, .1, .2, 32, 7, 9, 2.1, 1.7, 2.8), A(.12, .1, .2, 34, 7, 9, 2.1, 1.7, 2.8), A(.2, .14, .34, 58, 14, 13, 2.2, 2.0, 4.5)],
    heavy: A(.36, .14, .42, 108, 30, 24, 2.4, 1.4, 7) },
  spear: { name: "Копьё", turn: .92, move: 1, twoHanded: true, metal: true,
    light: [A(.3, .12, .32, 56, 15, 14, 3.9, .8, 2.4), A(.26, .12, .34, 58, 16, 14, 3.9, .8, 2.4), A(.38, .16, .5, 84, 28, 19, 3.6, 2.8, 3)],
    heavy: A(.55, .15, .58, 140, 55, 30, 4.3, .8, 8) },
  scythe: { name: "Коса", turn: .85, move: .96, twoHanded: true, metal: true,
    light: [A(.34, .16, .4, 66, 20, 17, 3.3, 3.0, 2.6), A(.3, .16, .4, 70, 22, 17, 3.3, 3.0, 2.6), A(.42, .2, .55, 96, 34, 22, 3.5, 4.2, 3)],
    heavy: A(.6, .22, .62, 155, 60, 34, 3.7, 4.5, 4) },
  sickle: { name: "Серп", turn: 1.1, move: 1.04, twoHanded: false, metal: true,
    light: [A(.2, .12, .26, 44, 11, 12, 2.5, 2.2, 2.6), A(.18, .12, .28, 46, 11, 12, 2.5, 2.2, 2.6), A(.28, .16, .42, 70, 20, 16, 2.6, 3.0, 4)],
    heavy: A(.45, .16, .5, 120, 40, 28, 2.8, 2.4, 6) },
  bow: { name: "Жильный лук", turn: 1, move: 1, twoHanded: true, metal: false,
    light: [A(.36, .05, .3, 62, 14, 11, 34, .2, 0), A(.3, .05, .3, 62, 14, 11, 34, .2, 0), A(.3, .05, .4, 74, 20, 13, 34, .2, 0)],
    heavy: A(.75, .05, .5, 160, 55, 28, 45, .2, 0) },
  tome: { name: "Литургия", turn: 1, move: 1, twoHanded: false, metal: false,
    light: [A(.24, .12, .3, 40, 10, 12, 2.5, 2.0, 2.2), A(.22, .12, .3, 42, 10, 12, 2.5, 2.0, 2.2), A(.3, .14, .44, 58, 18, 15, 2.7, 2.2, 3)],
    heavy: A(.55, .14, .55, 96, 40, 26, 2.9, 2.2, 4) },
  bell: { name: "Колокольный посох", turn: .85, move: .95, twoHanded: true, metal: true,
    light: [A(.34, .14, .38, 60, 24, 16, 3.0, 2.2, 2.4), A(.32, .14, .4, 62, 26, 16, 3.0, 2.2, 2.4), A(.46, .16, .55, 90, 42, 21, 3.2, 1.6, 3)],
    heavy: A(.66, .16, .62, 140, 80, 34, 3.4, 2.0, 4) },
  coffin: { name: "Гроб на цепи", turn: .68, move: .88, twoHanded: true, metal: false,
    light: [A(.44, .16, .46, 68, 36, 19, 2.9, 2.2, 3), A(.42, .16, .48, 72, 38, 19, 2.9, 2.2, 3), A(.56, .18, .62, 104, 56, 24, 3.1, 2.8, 3.6)],
    heavy: A(.75, .2, .72, 160, 100, 36, 3.3, 2.0, 6) },
  lantern: { name: "Фонарный крюк", turn: 1, move: 1.02, twoHanded: false, metal: true,
    light: [A(.28, .13, .32, 46, 14, 13, 2.9, 2.0, 2.4), A(.26, .13, .34, 48, 15, 13, 2.9, 2.0, 2.4), A(.36, .16, .46, 66, 24, 17, 3.0, 2.6, 3.4)],
    heavy: A(.54, .16, .55, 105, 45, 28, 3.2, 2.2, 5) },
  fists: { name: "Кулаки", turn: 1.3, move: 1.14, twoHanded: false, metal: false,
    light: [A(.14, .1, .2, 30, 14, 8, 1.8, 1.5, 3), A(.14, .1, .2, 32, 14, 8, 1.8, 1.5, 3), A(.22, .12, .34, 54, 30, 13, 2.0, 1.6, 4)],
    heavy: A(.4, .14, .44, 100, 60, 24, 2.1, 1.5, 7) },
  claws: { name: "Когти", turn: 1, move: 1.05, twoHanded: false, metal: false,
    light: [A(.3, .15, .35, 55, 20, 0, 2.6, 2.2, 3), A(.28, .15, .35, 55, 20, 0, 2.6, 2.2, 3), A(.4, .18, .5, 80, 34, 0, 2.8, 2.6, 4)],
    heavy: A(.6, .2, .6, 120, 60, 0, 3, 2.4, 6) },
};

export const KICK: AttackDef = A(.28, .12, .42, 18, 30, 18, 2.0, 1.2, 3);

export interface WeaponDef { id: string; name: string; kind: WeaponKind; note: string; dmg: number; }
export interface Mutation { name: string; desc: string; pow?: number; cd?: number; dur?: number; rad?: number; }
export interface AbilityDef {
  key: "Q" | "E" | "F" | "R";
  name: string; desc: string; cd: number; cost: number; icon: string;
  muts: [Mutation, Mutation];
}

const M = (name: string, desc: string, o: Partial<Mutation>): Mutation => ({ name, desc, ...o });
const power = (name: string) => M(name, "+40% урона и силы эффекта", { pow: 1.4 });
const haste = (name: string) => M(name, "−35% перезарядки", { cd: .65 });
const wide = (name: string) => M(name, "+40% радиуса действия", { rad: 1.4 });
const long = (name: string) => M(name, "+50% длительности", { dur: 1.5 });
const Ab = (key: AbilityDef["key"], name: string, icon: string, cd: number, cost: number, desc: string, muts: [Mutation, Mutation]): AbilityDef =>
  ({ key, name, icon, cd, cost, desc, muts });

export interface HeroDef {
  id: HeroId; name: string; title: string; role: string; diff: number; portrait: number;
  lore: string; color: number; cloth: number;
  hp: number; stam: number; poise: number; speed: number; res: number; resName: string;
  armor: ArmorKind;
  weapons: WeaponDef[];
  abilities: [AbilityDef, AbilityDef, AbilityDef, AbilityDef];
  branches: [string, string, string];
  branchNotes: [string, string, string];
}

export const HEROES: HeroDef[] = [
  {
    id: "morvein", name: "Морвейн", title: "Расколотый", role: "Дуэлянт · керри", diff: 5, portrait: 0,
    lore: "Рыцарь, чья душа разрублена пополам. Вторая половина помнит всё, что первая хотела бы забыть.",
    color: 0xff7a2a, cloth: 0x3a1c12, hp: 1180, stam: 120, poise: 90, speed: 6.2, res: 100, resName: "Осколки", armor: "medium",
    weapons: [
      { id: "sword", name: "Клинок Клятвы", kind: "sword", note: "Быстрые комбо, ровный темп", dmg: 1 },
      { id: "swordshield", name: "Щит и клинок", kind: "swordshield", note: "Крепкий блок, шире окно парирования", dmg: 1 },
      { id: "greatsword", name: "Разлом", kind: "greatsword", note: "Медленно и сокрушительно", dmg: 1 },
    ],
    abilities: [
      Ab("Q", "Раскол", "⚔", 18, 30, "Из тела выходит двойник с копией снаряжения и половиной выносливости.", [power("Плотная тень"), haste("Лёгкий разрыв")]),
      Ab("E", "Обмен", "⇄", 3, 0, "Мгновенно переключает вас между телами.", [haste("Тонкая нить"), M("Клинок перехода", "Удар по площади при обмене", { pow: 1.5 })]),
      Ab("F", "Приказ", "☝", 1, 0, "Двойник: держит блок → следует → атакует цель.", [haste("Воля"), M("Ярость половины", "Двойник бьёт сильнее", { pow: 1.4 })]),
      Ab("R", "Эхо", "◎", 45, 50, "Двойник-эхо повторяет ваши последние 5 секунд боя с того же места.", [power("Гулкое эхо"), haste("Незабытое")]),
    ],
    branches: ["Близнецы", "Щитоносец", "Жертва"],
    branchNotes: ["Двойник-мечник, общий натиск", "Защита и выживание обоих тел", "Двойник взрывается при гибели"],
  },
  {
    id: "greta", name: "Грета", title: "Мать Падали", role: "Боец · пушер", diff: 4, portrait: 1,
    lore: "Её дети — из костей и гнили. Она кормит их павшими, и они помнят, чем были.",
    color: 0x9dbf4a, cloth: 0x3b3320, hp: 1100, stam: 110, poise: 80, speed: 6.1, res: 100, resName: "Голод", armor: "medium",
    weapons: [
      { id: "spear", name: "Охотничье копьё", kind: "spear", note: "Дальние уколы из-за спины зверя", dmg: 1 },
      { id: "scythe", name: "Жатва", kind: "scythe", note: "Широкие дуги по толпе", dmg: 1 },
    ],
    abilities: [
      Ab("Q", "Натравить", "🐺", 9, 20, "Зверь прыгает на цель, сбивая стойку.", [power("Бешенство"), haste("Послушание")]),
      Ab("E", "Рокировка", "⇄", 12, 10, "Поменяться местами со зверем.", [haste("Кровная тропа"), M("Удар прибытия", "Взрыв гнили при рокировке", { pow: 1.5 })]),
      Ab("F", "Кормить", "🦴", 2, 0, "Скормить ближайший труп. Паломник → панцирь, катакомбы → крылья, босс → яд. Без зверя — вырастить нового.", [power("Жирная пища"), haste("Жадность")]),
      Ab("R", "Слияние", "☣", 60, 50, "Грета сливается со зверем в чудовище.", [long("Вечное чудовище"), power("Колосс")]),
    ],
    branches: ["Вожак", "Охотница", "Чудовище"],
    branchNotes: ["Сильный зверь, слабая хозяйка", "Копьё и ловкость", "Долгое слияние"],
  },
  {
    id: "kastian", name: "Кастиан", title: "Еретик-Литургист", role: "Маг", diff: 5, portrait: 2,
    lore: "Его отлучили за то, что он научил меч молиться. Слово выбирает смысл, жест — форму.",
    color: 0xff4a3a, cloth: 0x5a120e, hp: 960, stam: 105, poise: 60, speed: 6, res: 140, resName: "Скверна", armor: "light",
    weapons: [
      { id: "tome", name: "Еретическая литургия", kind: "tome", note: "Быстрые жесты, дешёвые слова", dmg: 1 },
      { id: "sickle", name: "Ритуальный серп", kind: "sickle", note: "Больше ближнего боя", dmg: .96 },
    ],
    abilities: [
      Ab("Q", "Слово: Пламя", "🔥", .5, 0, "Лёгкий — снаряд, тяжёлый — взрыв, уклонение — огненный след, блок — горящий щит.", [power("Инквизиция"), haste("Скороговорка")]),
      Ab("E", "Слово: Кровь", "🩸", .5, 0, "Лёгкий — метка, тяжёлый — казнь издали, уклонение — рывок сквозь врага, блок — вампиризм.", [power("Густая кровь"), haste("Шёпот")]),
      Ab("F", "Слово: Кость", "🦴", .5, 0, "Лёгкий — шипы, тяжёлый — стена, уклонение — ловушка, блок — панцирь.", [power("Мощи"), haste("Хруст")]),
      Ab("R", "Двуязычие", "✶", 40, 30, "8 секунд жесты произносят два слова сразу.", [long("Проповедь"), haste("Ересь")]),
    ],
    branches: ["Пироман", "Гемомант", "Костяной"],
    branchNotes: ["Взрывы и огонь", "Вампиризм и казни", "Контроль и панцирь"],
  },
  {
    id: "ord", name: "Орд", title: "Колокольный Мастер", role: "Контроль · стратег", diff: 4, portrait: 3,
    lore: "Он отлил первый колокол из мечей своих прихожан. Каждый звон — чьё-то имя.",
    color: 0xd9a441, cloth: 0x43311a, hp: 1150, stam: 115, poise: 110, speed: 5.8, res: 100, resName: "Резонанс", armor: "heavy",
    weapons: [
      { id: "bell", name: "Посох-колокол", kind: "bell", note: "Оглушающие удары", dmg: 1 },
      { id: "hammer", name: "Молот литейщика", kind: "hammer", note: "Осадный урон", dmg: 1 },
    ],
    abilities: [
      Ab("Q", "Отлить колокол", "🔔", 8, 20, "Ставит колокол (до 3). Колокола соединяются натянутыми цепями, цепь сбивает с ног.", [haste("Литейный двор"), power("Тяжёлая бронза")]),
      Ab("E", "Перескок", "⛓", 6, 10, "Мгновенный перенос по цепи к колоколу, на который смотрите.", [haste("Смазанные звенья"), M("Гулкое прибытие", "Оглушает при прибытии", { pow: 1.5 })]),
      Ab("F", "Обрушение", "⤓", 10, 20, "Обрушивает ближайший к прицелу колокол: урон и оглушение.", [wide("Широкий звон"), power("Осада")]),
      Ab("R", "Набат", "♬", 50, 40, "Вся сеть звонит по очереди, волна идёт по цепям.", [power("Судный звон"), haste("Неумолчный")]),
    ],
    branches: ["Крепость", "Ганкер", "Звонарь"],
    branchNotes: ["Стойкость у колоколов", "Скорость и мобильность", "Урон по обелискам"],
  },
  {
    id: "bran", name: "Бран", title: "Гробоносец", role: "Танк · инициатор", diff: 2, portrait: 4,
    lore: "Он носит гроб для того, кого не смог похоронить. Пока крышка пуста, в ней поместится кто угодно.",
    color: 0x8aa4b8, cloth: 0x222830, hp: 1550, stam: 130, poise: 160, speed: 5.5, res: 100, resName: "Скорбь", armor: "heavy",
    weapons: [
      { id: "coffin", name: "Гроб на цепи", kind: "coffin", note: "Ломает стойку", dmg: 1 },
      { id: "hammer", name: "Могильный молот", kind: "hammer", note: "Больше урона", dmg: 1 },
    ],
    abilities: [
      Ab("Q", "Удар гробом", "⚰", 8, 20, "Обрушивает гроб перед собой, сбивая стойку по площади.", [wide("Широкая крышка"), power("Свинцовая обивка")]),
      Ab("E", "Цепь-захват", "⛓", 11, 20, "Цепь притягивает первого врага на линии.", [haste("Быстрая лебёдка"), power("Крюк")]),
      Ab("F", "Подобрать павшего", "✚", 3, 0, "Подобрать павшего союзника и донести до костра — он воскреснет.", [haste("Скорбный долг"), M("Живой груз", "Союзник встаёт с полным здоровьем", { pow: 1.4 })]),
      Ab("R", "Погребение", "⛨", 55, 50, "Запирает врага в гроб и уносит с собой.", [long("Долгое отпевание"), power("Гвозди")]),
    ],
    branches: ["Надгробие", "Ловец", "Могильщик"],
    branchNotes: ["Непробиваемость", "Захваты и контроль", "Спасение союзников"],
  },
  {
    id: "ilva", name: "Ильва", title: "Кровавая Сестра", role: "Целитель · поддержка", diff: 3, portrait: 5,
    lore: "Её орден лечит только пролитым. Сестра Ильва следит, чтобы проливать было что.",
    color: 0xd0203a, cloth: 0x2a0d14, hp: 1060, stam: 115, poise: 75, speed: 6.2, res: 120, resName: "Кровь", armor: "light",
    weapons: [
      { id: "sickle", name: "Монастырский серп", kind: "sickle", note: "Кровоточащие порезы", dmg: 1 },
      { id: "scythe", name: "Коса послушницы", kind: "scythe", note: "Широкие дуги", dmg: .96 },
    ],
    abilities: [
      Ab("Q", "Причастие", "♥", 7, 30, "Лечит союзников вокруг, впитывая лужи крови.", [power("Полная чаша"), haste("Литания")]),
      Ab("E", "Кровные узы", "∞", 16, 20, "Делит урон между вами и союзником.", [long("Обет"), wide("Дальняя нить")]),
      Ab("F", "Жатва крови", "☽", 8, 15, "Дуга серпом: кровотечение и лужа крови.", [power("Артерия"), haste("Монашка")]),
      Ab("R", "Кровавый потоп", "☠", 60, 60, "Все лужи крови вокруг лечат своих и замедляют чужих.", [long("Половодье"), wide("Море")]),
    ],
    branches: ["Целительница", "Воительница", "Чума"],
    branchNotes: ["Сильное лечение", "Боевая монахиня с серпом", "Болезни и яды"],
  },
  {
    id: "osip", name: "Осип", title: "Фонарщик", role: "Поддержка · обзор", diff: 2, portrait: 6,
    lore: "Он зажигал фонари, пока в городе не осталось никого, кто боялся бы темноты. Кроме него.",
    color: 0xffc860, cloth: 0x3a2e1a, hp: 1120, stam: 115, poise: 85, speed: 6.1, res: 100, resName: "Масло", armor: "medium",
    weapons: [
      { id: "lantern", name: "Фонарный крюк", kind: "lantern", note: "Дальний крюк", dmg: 1 },
      { id: "spear", name: "Пика стражи", kind: "spear", note: "Уколы на расстоянии", dmg: .96 },
    ],
    abilities: [
      Ab("Q", "Брошенный фонарь", "🏮", 10, 20, "Фонарь освещает зону, жжёт и раскрывает врагов.", [wide("Яркий фитиль"), haste("Запас масла")]),
      Ab("E", "Жатва душ", "❂", 6, 0, "Забирает все Пятна душ союзников поблизости, сохраняя их Пепел, и лечится.", [wide("Зов"), haste("Ловкие пальцы")]),
      Ab("F", "Маяк", "⇱", 30, 30, "Самый раненый союзник телепортируется к фонарю.", [haste("Путеводный свет"), M("Тёплый свет", "Прибывший лечится", { pow: 1.5 })]),
      Ab("R", "Кромешная тьма", "●", 70, 60, "Тьма для врагов, свет для своих.", [long("Долгая ночь"), wide("Бездна")]),
    ],
    branches: ["Маяк", "Жнец", "Поджигатель"],
    branchNotes: ["Поддержка команды", "Сбор душ и пепла", "Огонь и урон"],
  },
  {
    id: "faceless", name: "Безликая", title: "Вор Оружия", role: "Убийца", diff: 5, portrait: 7,
    lore: "У неё нет лица, потому что она ещё не выбрала. Ваше может подойти.",
    color: 0xb8b0e0, cloth: 0x17161f, hp: 980, stam: 135, poise: 60, speed: 6.6, res: 100, resName: "Личины", armor: "light",
    weapons: [
      { id: "daggers", name: "Кинжалы без имени", kind: "daggers", note: "Самые быстрые удары", dmg: 1 },
      { id: "sword", name: "Чужой меч", kind: "sword", note: "Ровный бой", dmg: .97 },
    ],
    abilities: [
      Ab("Q", "Срезать лицо", "🎭", 8, 0, "У трупа врага: получить его оружейный стиль и умение.", [haste("Острая бритва"), power("Точная копия")]),
      Ab("E", "Украденный дар", "✦", 12, 25, "Использует украденное умение.", [haste("Память тела"), power("Лучше оригинала")]),
      Ab("F", "Личина", "👁", 24, 20, "Принимает облик врага: боты перестают вас замечать.", [long("Долгая роль"), haste("Актриса")]),
      Ab("R", "Из тени", "🗡", 35, 40, "Рывок за спину цели и удар чудовищной силы.", [power("Смертный приговор"), haste("Тень тени")]),
    ],
    branches: ["Шпионка", "Коллекционер", "Клинки"],
    branchNotes: ["Обман и мобильность", "Украденные умения", "Чистое убийство"],
  },
  {
    id: "garret", name: "Гаррет", title: "Ржавый Палач", role: "Боец · берсерк", diff: 2, portrait: 8,
    lore: "Каждая казнь добавляет мечу веса. Он давно не может его поднять — и всё равно поднимает.",
    color: 0xc85a30, cloth: 0x2e1c14, hp: 1350, stam: 125, poise: 130, speed: 5.8, res: 100, resName: "Ярость", armor: "heavy",
    weapons: [
      { id: "greatsword", name: "Ржавый приговор", kind: "greatsword", note: "Тяжелеет с казнями", dmg: 1 },
      { id: "axe", name: "Топор палача", kind: "axe", note: "Мощные рубящие", dmg: 1 },
    ],
    abilities: [
      Ab("Q", "Удар с разгона", "➹", 9, 20, "Мощный бросок вперёд с сокрушающим ударом.", [power("Таран"), haste("Неудержимый")]),
      Ab("E", "Метнуть меч", "↷", 3, 10, "Швырнуть оружие и драться кулаками. Повторно — призвать назад.", [power("Гильотина"), wide("Крутящийся клинок")]),
      Ab("F", "Приговор", "☠", 14, 30, "Казнящий удар: по раненым урон втрое. Казнь утяжеляет меч.", [power("Без апелляций"), haste("Очередь на плаху")]),
      Ab("R", "Не умирать", "♾", 65, 40, "4 секунды вы не можете умереть. Потом придётся расплатиться.", [long("Отсрочка"), haste("Упрямство")]),
    ],
    branches: ["Палач", "Берсерк", "Железо"],
    branchNotes: ["Казни и вес меча", "Урон на низком здоровье", "Стойкость"],
  },
  {
    id: "nessa", name: "Нэсса", title: "Жильная", role: "Дальний бой", diff: 3, portrait: 9,
    lore: "Она не тратит стрелы. Она их возвращает — вместе с тем, в чём они застряли.",
    color: 0x6ac8a0, cloth: 0x1c2a22, hp: 970, stam: 125, poise: 60, speed: 6.4, res: 100, resName: "Жилы", armor: "light",
    weapons: [
      { id: "bow", name: "Жильный лук", kind: "bow", note: "12 стрел, они конечны", dmg: 1 },
      { id: "spear", name: "Гарпунное копьё", kind: "spear", note: "Ближний бой вместо лука", dmg: 1.05 },
    ],
    abilities: [
      Ab("Q", "Выдернуть жилы", "↺", 9, 15, "Все стрелы возвращаются, разрывая тела.", [power("Зазубрины"), haste("Быстрые руки")]),
      Ab("E", "Растяжка", "⌇", 12, 20, "Натягивает жилу-ловушку в точке прицела.", [long("Крепкая жила"), power("Струна смерти")]),
      Ab("F", "Отскок", "⤺", 8, 10, "Прыжок назад с веером стрел.", [haste("Лёгкость"), power("Веер")]),
      Ab("R", "Гарпун", "⚓", 40, 40, "Гарпун притягивает цель и оглушает.", [power("Китобой"), haste("Заряжено")]),
    ],
    branches: ["Снайпер", "Ткачиха", "Танцовщица"],
    branchNotes: ["Дальний урон", "Ловушки и жилы", "Мобильность"],
  },
];

export const heroById = (id: HeroId) => HEROES.find((h) => h.id === id)!;

export const ARMORS: Record<ArmorKind, { name: string; desc: string; reduce: number; speed: number; dodge: string; poise: number }> = {
  light: { name: "Лёгкая", desc: "Быстрый шаг с неуязвимостью. Мало защиты.", reduce: .05, speed: 1.06, dodge: "Шаг", poise: .8 },
  medium: { name: "Средняя", desc: "Классический перекат. Баланс.", reduce: .16, speed: 1, dodge: "Перекат", poise: 1 },
  heavy: { name: "Тяжёлая", desc: "Тяжёлый рывок плечом. Много защиты и стойкости.", reduce: .28, speed: .92, dodge: "Рывок", poise: 1.35 },
};

export const FLASKS: Record<FlaskKind, { name: string; desc: string }> = {
  heal: { name: "Лечебная", desc: "Восстанавливает 45% здоровья" },
  fire: { name: "Огненная", desc: "Лечит 25% и поджигает оружие на 10 с" },
  blood: { name: "Кровавая", desc: "Лечит 20% и даёт вампиризм на 10 с" },
};

export interface Talisman { id: string; name: string; desc: string; cost: number; }
export const TALISMANS: Talisman[] = [
  { id: "wolf", name: "Волчий клык", desc: "+18% урона по врагам с низким здоровьем и +8% скорости", cost: 260 },
  { id: "saint", name: "Палец святого", desc: "+30% восстановления выносливости", cost: 240 },
  { id: "anvil", name: "Наковальня", desc: "+45% урона по стойкости", cost: 280 },
  { id: "leech", name: "Пиявка", desc: "Удары лечат на 9% урона", cost: 320 },
  { id: "mirror", name: "Зеркальце вдовы", desc: "Окно парирования +60%", cost: 230 },
  { id: "ember", name: "Живой уголь", desc: "Тяжёлые атаки поджигают", cost: 300 },
  { id: "crown", name: "Терновый венец", desc: "Возвращает 20% урона в ближнем бою", cost: 270 },
  { id: "bellcharm", name: "Малый колокол", desc: "−20% перезарядки умений", cost: 340 },
];
