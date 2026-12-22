// Entry button must respond immediately, even while the 3D module
// (and its CDN engine) is still loading on a slow connection.
// It also unlocks audio synchronously inside the tap gesture:
// iOS Safari / WeChat only allow AudioContext creation+resume during a
// user gesture, and the module (music engine) may load seconds later,
// by which time the gesture is gone and the context stays suspended
// (page appears to have no sound). The shared context created here is
// reused by the music engine via window.__xtreeAudioCtx.
(function () {
  function unlockAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!window.__xtreeAudioCtx) window.__xtreeAudioCtx = new AC();
      var ctx = window.__xtreeAudioCtx;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        var p = ctx.resume();
        if (p && p.catch) p.catch(function () {});
      }
      // Silent buffer blip: classic iOS unlock so later scheduled
      // sounds are allowed even if resume() resolved after the gesture.
      var buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      return ctx;
    } catch (e) { return null; }
  }
  window.__xtreeUnlockAudio = unlockAudio;
  // WeChat in-app browser: bridge-ready also counts as an unlock moment.
  document.addEventListener('WeixinJSBridgeReady', function () {
    if (window.__xtreeEntered) unlockAudio();
  }, false);

  var btn = document.getElementById('enterBtn');
  if (!btn) return;
  btn.addEventListener('click', function () {
    unlockAudio(); // must stay synchronous inside the gesture
    window.__xtreeEntered = true;
    document.body.classList.add('entered');
    var entry = document.getElementById('entry');
    if (entry) {
      entry.classList.add('gone');
      setTimeout(function () { entry.classList.add('hidden'); }, 800);
    }
    if (window.__xtreeEnter) window.__xtreeEnter();
  });
})();
