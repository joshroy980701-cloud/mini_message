export interface OnlineMediaItem {
  id: string;
  label: string;
  char?: string;
  code: string;
  category: "reaction" | "love" | "cute" | "gesture";
  url: string;
  fallbackUrl: string;
}

const notoWebp = (code: string) =>
  `https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.webp`;

const notoGif = (code: string) =>
  `https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.gif`;

const twemojiSvg = (code: string) =>
  `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${code}.svg`;

export const ONLINE_EMOJIS: OnlineMediaItem[] = [
  { id: "em-1", label: "笑哭", char: "😂", code: "1f602", category: "reaction", url: notoWebp("1f602"), fallbackUrl: twemojiSvg("1f602") },
  { id: "em-2", label: "笑翻", char: "🤣", code: "1f923", category: "reaction", url: notoWebp("1f923"), fallbackUrl: twemojiSvg("1f923") },
  { id: "em-3", label: "色眯眯", char: "😍", code: "1f60d", category: "love", url: notoWebp("1f60d"), fallbackUrl: twemojiSvg("1f60d") },
  { id: "em-4", label: "滿滿愛心", char: "🥰", code: "1f970", category: "love", url: notoWebp("1f970"), fallbackUrl: twemojiSvg("1f970") },
  { id: "em-5", label: "飛吻", char: "😘", code: "1f618", category: "love", url: notoWebp("1f618"), fallbackUrl: twemojiSvg("1f618") },
  { id: "em-6", label: "墨鏡酷", char: "😎", code: "1f60e", category: "reaction", url: notoWebp("1f60e"), fallbackUrl: twemojiSvg("1f60e") },
  { id: "em-7", label: "派對慶祝", char: "🥳", code: "1f973", category: "gesture", url: notoWebp("1f973"), fallbackUrl: twemojiSvg("1f973") },
  { id: "em-8", label: "大哭", char: "😭", code: "1f62d", category: "reaction", url: notoWebp("1f62d"), fallbackUrl: twemojiSvg("1f62d") },
  { id: "em-9", label: "尖叫嚇到", char: "😱", code: "1f631", category: "reaction", url: notoWebp("1f631"), fallbackUrl: twemojiSvg("1f631") },
  { id: "em-10", label: "生氣氣", char: "😡", code: "1f621", category: "reaction", url: notoWebp("1f621"), fallbackUrl: twemojiSvg("1f621") },
  { id: "em-11", label: "思考中", char: "🤔", code: "1f914", category: "reaction", url: notoWebp("1f914"), fallbackUrl: twemojiSvg("1f914") },
  { id: "em-12", label: "拜託可憐", char: "🥺", code: "1f97a", category: "cute", url: notoWebp("1f97a"), fallbackUrl: twemojiSvg("1f97a") },
  { id: "em-13", label: "震驚爆炸", char: "🤯", code: "1f92f", category: "reaction", url: notoWebp("1f92f"), fallbackUrl: twemojiSvg("1f92f") },
  { id: "em-14", label: "星星眼", char: "🤩", code: "1f929", category: "reaction", url: notoWebp("1f929"), fallbackUrl: twemojiSvg("1f929") },
  { id: "em-15", label: "尷尬流汗", char: "😅", code: "1f605", category: "reaction", url: notoWebp("1f605"), fallbackUrl: twemojiSvg("1f605") },
  { id: "em-16", label: "倒立微笑", char: "🙃", code: "1f643", category: "reaction", url: notoWebp("1f643"), fallbackUrl: twemojiSvg("1f643") },
  { id: "em-17", label: "抱抱", char: "🤗", code: "1f917", category: "love", url: notoWebp("1f917"), fallbackUrl: twemojiSvg("1f917") },
  { id: "em-18", label: "想睡覺", char: "😴", code: "1f634", category: "cute", url: notoWebp("1f634"), fallbackUrl: twemojiSvg("1f634") },
  { id: "em-19", label: "小天使", char: "😇", code: "1f607", category: "cute", url: notoWebp("1f607"), fallbackUrl: twemojiSvg("1f607") },
  { id: "em-20", label: "小惡魔", char: "😈", code: "1f608", category: "reaction", url: notoWebp("1f608"), fallbackUrl: twemojiSvg("1f608") },
  { id: "em-21", label: "讚啦", char: "👍", code: "1f44d", category: "gesture", url: notoWebp("1f44d"), fallbackUrl: twemojiSvg("1f44d") },
  { id: "em-22", label: "拍手鼓掌", char: "👏", code: "1f44f", category: "gesture", url: notoWebp("1f44f"), fallbackUrl: twemojiSvg("1f44f") },
  { id: "em-23", label: "感謝合十", char: "🙏", code: "1f64f", category: "gesture", url: notoWebp("1f64f"), fallbackUrl: twemojiSvg("1f64f") },
  { id: "em-24", label: "閃亮愛心", char: "💖", code: "1f496", category: "love", url: notoWebp("1f496"), fallbackUrl: twemojiSvg("1f496") },
];

export const ONLINE_STICKERS: OnlineMediaItem[] = [
  { id: "st-1", label: "可愛狗狗", code: "1f436", category: "cute", url: twemojiSvg("1f436"), fallbackUrl: notoWebp("1f436") },
  { id: "st-2", label: "萌萌貓咪", code: "1f431", category: "cute", url: twemojiSvg("1f431"), fallbackUrl: notoWebp("1f431") },
  { id: "st-3", label: "小熊維尼風", code: "1f43b", category: "cute", url: twemojiSvg("1f43b"), fallbackUrl: notoWebp("1f43b") },
  { id: "st-4", label: "圓滾滾熊貓", code: "1f43c", category: "cute", url: twemojiSvg("1f43c"), fallbackUrl: notoWebp("1f43c") },
  { id: "st-5", label: "夢幻獨角獸", code: "1f984", category: "cute", url: twemojiSvg("1f984"), fallbackUrl: notoWebp("1f984") },
  { id: "st-6", label: "呆萌企鵝", code: "1f427", category: "cute", url: twemojiSvg("1f427"), fallbackUrl: notoWebp("1f427") },
  { id: "st-7", label: "調皮小幽靈", code: "1f47b", category: "cute", url: twemojiSvg("1f47b"), fallbackUrl: notoWebp("1f47b") },
  { id: "st-8", label: "一箭穿心", code: "1f498", category: "love", url: twemojiSvg("1f498"), fallbackUrl: notoWebp("1f498") },
  { id: "st-9", label: "閃耀粉紅心", code: "1f496", category: "love", url: twemojiSvg("1f496"), fallbackUrl: notoWebp("1f496") },
  { id: "st-10", label: "火焰全開", code: "1f525", category: "reaction", url: twemojiSvg("1f525"), fallbackUrl: notoWebp("1f525") },
  { id: "st-11", label: "拉炮慶祝", code: "1f389", category: "gesture", url: twemojiSvg("1f389"), fallbackUrl: notoWebp("1f389") },
  { id: "st-12", label: "火箭升空", code: "1f680", category: "gesture", url: twemojiSvg("1f680"), fallbackUrl: notoWebp("1f680") },
  { id: "st-13", label: "一百分滿分", code: "1f4af", category: "gesture", url: twemojiSvg("1f4af"), fallbackUrl: notoWebp("1f4af") },
  { id: "st-14", label: "閃亮登場", code: "2728", category: "gesture", url: twemojiSvg("2728"), fallbackUrl: notoWebp("2728") },
  { id: "st-15", label: "肌肉加油", code: "1f4aa", category: "gesture", url: twemojiSvg("1f4aa"), fallbackUrl: notoWebp("1f4aa") },
  { id: "st-16", label: "彩虹好心情", code: "1f308", category: "love", url: twemojiSvg("1f308"), fallbackUrl: notoWebp("1f308") },
];

export const ONLINE_GIFS: OnlineMediaItem[] = [
  { id: "gif-1", label: "笑到流淚", code: "1f602", category: "reaction", url: notoGif("1f602"), fallbackUrl: twemojiSvg("1f602") },
  { id: "gif-2", label: "滿地打滾大笑", code: "1f923", category: "reaction", url: notoGif("1f923"), fallbackUrl: twemojiSvg("1f923") },
  { id: "gif-3", label: "愛心噴發", code: "1f970", category: "love", url: notoGif("1f970"), fallbackUrl: twemojiSvg("1f970") },
  { id: "gif-4", label: "送你一個飛吻", code: "1f618", category: "love", url: notoGif("1f618"), fallbackUrl: twemojiSvg("1f618") },
  { id: "gif-5", label: "派對狂歡", code: "1f973", category: "gesture", url: notoGif("1f973"), fallbackUrl: twemojiSvg("1f973") },
  { id: "gif-6", label: "狂按讚", code: "1f44d", category: "gesture", url: notoGif("1f44d"), fallbackUrl: twemojiSvg("1f44d") },
  { id: "gif-7", label: "熱烈鼓掌", code: "1f44f", category: "gesture", url: notoGif("1f44f"), fallbackUrl: twemojiSvg("1f44f") },
  { id: "gif-8", label: "崩潰大哭", code: "1f62d", category: "reaction", url: notoGif("1f62d"), fallbackUrl: twemojiSvg("1f62d") },
  { id: "gif-9", label: "頭腦爆炸", code: "1f92f", category: "reaction", url: notoGif("1f92f"), fallbackUrl: twemojiSvg("1f92f") },
  { id: "gif-10", label: "火冒三丈", code: "1f621", category: "reaction", url: notoGif("1f621"), fallbackUrl: twemojiSvg("1f621") },
  { id: "gif-11", label: "可憐兮兮", code: "1f97a", category: "cute", url: notoGif("1f97a"), fallbackUrl: twemojiSvg("1f97a") },
  { id: "gif-12", label: "溫暖擁抱", code: "1f917", category: "love", url: notoGif("1f917"), fallbackUrl: twemojiSvg("1f917") },
  { id: "gif-13", label: "萌犬搖頭", code: "1f436", category: "cute", url: notoGif("1f436"), fallbackUrl: twemojiSvg("1f436") },
  { id: "gif-14", label: "貓咪賣萌", code: "1f431", category: "cute", url: notoGif("1f431"), fallbackUrl: twemojiSvg("1f431") },
  { id: "gif-15", label: "熊貓打滾", code: "1f43c", category: "cute", url: notoGif("1f43c"), fallbackUrl: twemojiSvg("1f43c") },
  { id: "gif-16", label: "跳動愛心", code: "1f496", category: "love", url: notoGif("1f496"), fallbackUrl: twemojiSvg("1f496") },
  { id: "gif-17", label: "燃燒熱情", code: "1f525", category: "reaction", url: notoGif("1f525"), fallbackUrl: twemojiSvg("1f525") },
  { id: "gif-18", label: "慶祝拉炮", code: "1f389", category: "gesture", url: notoGif("1f389"), fallbackUrl: twemojiSvg("1f389") },
];

export interface OnlineGifResult {
  id: string;
  label: string;
  url: string;
  fallbackUrl?: string;
}

/** 搜尋線上 GIF（優先連線 Tenor 線上圖庫，並自動備援內建線上動態 GIF） */
export async function searchOnlineGifs(query: string): Promise<OnlineGifResult[]> {
  const trimmed = query.trim();
  const localMatches = ONLINE_GIFS.filter(
    (item) =>
      !trimmed ||
      item.label.toLowerCase().includes(trimmed.toLowerCase()) ||
      item.category.toLowerCase().includes(trimmed.toLowerCase())
  ).map((item) => ({
    id: item.id,
    label: item.label,
    url: item.url,
    fallbackUrl: item.fallbackUrl,
  }));

  if (!trimmed) {
    return localMatches;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://g.tenor.com/v1/search?q=${encodeURIComponent(
        trimmed
      )}&key=LIVDSRZULELA&limit=18&media_filter=minimal`,
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (res.ok) {
      const json = await res.json();
      const results = Array.isArray(json?.results) ? json.results : [];
      const remoteGifs: OnlineGifResult[] = results
        .map(
          (r: {
            id?: string;
            content_description?: string;
            media?: Array<{
              tinygif?: { url?: string };
              gif?: { url?: string };
            }>;
          }) => {
            const mediaObj = r.media?.[0];
            const gifUrl = mediaObj?.tinygif?.url || mediaObj?.gif?.url || "";
            if (!gifUrl) return null;
            return {
              id: `tenor-${r.id || Math.random()}`,
              label: r.content_description || trimmed,
              url: gifUrl,
            };
          }
        )
        .filter((x: OnlineGifResult | null): x is OnlineGifResult => Boolean(x));

      if (remoteGifs.length > 0) {
        return [...remoteGifs, ...localMatches];
      }
    }
  } catch {
    // 網路受限時自動使用內建線上動態 GIF 搜尋結果
  }

  return localMatches.length > 0
    ? localMatches
    : ONLINE_GIFS.map((item) => ({
        id: item.id,
        label: item.label,
        url: item.url,
        fallbackUrl: item.fallbackUrl,
      }));
}
