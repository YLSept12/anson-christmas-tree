import type { OrnamentColor, StandardOrnamentType } from '@anson-tree/shared';

export interface EggDefinition {
  readonly key: string;
  readonly name: string;
  readonly hint: string;
}

// Single source for all 13 easter eggs — keys match v1 localStorage exactly.
export const EGG_DEFS: readonly EggDefinition[] = [
  { key: 'star5', name: '点亮树顶星', hint: '连着点树顶的星星 5 次' },
  { key: 'shake', name: '雪崩', hint: '摇一摇手机，或三连点倒计时 / 按 S' },
  { key: 'merry', name: '金币雨', hint: '连点左上标题 5 次，或键盘敲 merry' },
  { key: 'moon', name: '流星与愿望', hint: '点月亮看流星，流星飞的时候再点一次' },
  { key: 'santa', name: '抓到圣诞老人', hint: '等圣诞老人划过月亮时点他' },
  { key: 'fastspin', name: '转太快啦', hint: '用力甩动画面' },
  { key: 'candle', name: '烛光模式', hint: '长按画面' },
  { key: 'keyword', name: '信里的暗号', hint: '在信里写下一个和圣诞有关的词' },
  { key: 'milestone25', name: '第 25 个装饰', hint: '树上挂满 25 个装饰' },
  { key: 'musicbox', name: '八音盒', hint: '快速连点音乐按钮 5 次' },
  { key: 'sign', name: '木牌祝福', hint: '点三下木牌' },
  { key: 'zoom', name: '凑近看星星', hint: '把镜头拉到最近' },
  { key: 'aurora', name: '极光为你亮起', hint: '双击夜空' },
] as const;

export const EGG_KEYS: ReadonlySet<string> = new Set(EGG_DEFS.map((e) => e.key));

export interface OrnamentTypeMeta {
  readonly key: StandardOrnamentType;
  readonly label: string;
}

export const ORNAMENT_TYPE_META: readonly OrnamentTypeMeta[] = [
  { key: 'ball', label: '彩球' },
  { key: 'star', label: '星星' },
  { key: 'bell', label: '铃铛' },
  { key: 'snowflake', label: '雪花' },
  { key: 'gift', label: '礼物盒' },
  { key: 'candy', label: '拐杖糖' },
] as const;

export interface OrnamentColorMeta {
  readonly key: OrnamentColor;
  readonly label: string;
  readonly css: string;
}

export const ORNAMENT_COLOR_META: readonly OrnamentColorMeta[] = [
  { key: 'red', label: '圣诞红', css: '#b3282f' },
  { key: 'gold', label: '香槟金', css: '#d2a659' },
  { key: 'silver', label: '银白', css: '#d4d9df' },
  { key: 'blue', label: '冰蓝', css: '#4a6f9e' },
  { key: 'pink', label: '樱粉', css: '#d596a4' },
  { key: 'green', label: '松绿', css: '#356b4f' },
  { key: 'purple', label: '紫晶', css: '#6f5b96' },
  { key: 'white', label: '珍珠白', css: '#e9e2d2' },
] as const;

export const TIER_LABELS_BY_SCORE: Readonly<Record<number, string>> = {
  5: '下层',
  6: '中下层',
  7: '中层',
  8: '中上层',
  9: '上层',
  10: '树顶附近',
};

export interface KeywordEggRule {
  readonly words: readonly string[];
  readonly msg: string;
  readonly fx: 'gold' | 'fire' | 'snow';
}

export const KEYWORD_EGGS: readonly KeywordEggRule[] = [
  { words: ['增肌', '肌肉', '蛋白'], msg: '祝你增肌成功，蛋白管够！', fx: 'gold' },
  { words: ['考试', '期末', '高分', '上岸'], msg: '考的都会，蒙的全对！', fx: 'fire' },
  { words: ['发财', '暴富', '有钱'], msg: '金币雨来啦，财运亨通！', fx: 'gold' },
  { words: ['健康', '平安'], msg: '平安健康，比什么都重要', fx: 'snow' },
  { words: ['rosé', 'rose', '朴彩英'], msg: '愿她的歌声陪你过圣诞', fx: 'gold' },
  { words: ['林俊杰', 'jj'], msg: '愿你抢到心仪的演唱会票', fx: 'fire' },
  { words: ['汤令山', 'gareth'], msg: '红馆见！', fx: 'fire' },
  { words: ['漫威', '复联', 'marvel'], msg: '英雄集结，圣诞快乐！', fx: 'fire' },
] as const;

export const MASCOT_LINES: readonly string[] = [
  '圣诞快乐！先答对关于树主人的小测验才能挂装饰，分数越高挂得越高哦',
  '答得越好，装饰挂得越高，满分到树顶！',
  '树旁的红色信箱，点它可以写信',
  '信只有主人能看到，放心写',
  '摇一摇手机试试？',
  '树顶的星星，点它五下看看',
  '月亮今晚好亮，点一下试试',
  '长按圣诞树，有烛光哦',
  '连点左上标题 5 次或敲 merry 会下金币雨',
  '把树转快一点，会有惊喜',
] as const;

export const HINT_BROWSE = '拖动旋转 · 点挂饰 · 点信箱 · 点小屋';
export const XMAS_TIMESTAMP = new Date('2026-12-25T00:00:00+08:00').getTime();
export const PHOTO_URL_RE = /^\/api\/photos\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
