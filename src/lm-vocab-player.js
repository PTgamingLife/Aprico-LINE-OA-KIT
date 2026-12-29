// 單字網頁的發音（程式代號 lm_vocab_）：整頁共用一個 <audio>，一次只播一個。
// 用 <audio>，不用 Web Audio：iPhone 要點了才能出聲，而且 Web Audio 在靜音模式會沒有聲音。
/** onState(key, state)：loading、playing、idle、error。 */
export function lmvPlayer(audio, onState, { timeoutMs = 10000, timer = setTimeout, untimer = clearTimeout } = {}) {
  let key = null, wait = 0;
  const to = (state) => {
    untimer(wait);
    const k = key;
    if (state === 'idle' || state === 'error') key = null;
    if (k !== null) onState(k, state);
  };
  audio.addEventListener('playing', () => to('playing'));
  audio.addEventListener('ended', () => to('idle'));
  // 換卡或換一個字時會先停掉，那時的錯誤不算。
  audio.addEventListener('error', () => key !== null && to('error'));
  return {
    get key() {
      return key;
    },
    /** 要在按下去的那一刻直接叫，中間不能先等別的事，不然 iPhone 不給播。 */
    play(k, url) {
      this.stop();
      key = k;
      if (!url) return to('error');
      onState(k, 'loading');
      audio.src = url;
      wait = timer(() => key === k && (audio.pause(), to('error')), timeoutMs);
      Promise.resolve(audio.play()).catch((e) => key === k && e?.name !== 'AbortError' && to('error'));
    },
    stop() {
      if (key === null) return;
      to('idle');
      audio.pause();
    },
  };
}
