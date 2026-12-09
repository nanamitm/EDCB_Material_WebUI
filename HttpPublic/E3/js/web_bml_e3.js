/*
E3用のweb-bml初期化処理。

js/web_bml.js (https://github.com/nanamitm/web-bml/tree/edcb/xtne6f-fixes のbundle)
を読み込んだ後に実行する。旧web_bml_play_ts.js (xtne6f/web-bmlのplay-ts) と同じ
グローバル関数を定義するため、ts-loader.jsからの呼び出し方は変わらない。

ts-loader.jsはデータ放送を初期化し直すときにこのスクリプトを読み込み直すため、
前回のインスタンスは動画コンテナを元の位置に戻して破棄してから作り直す。
*/
(() => {
  'use strict';
  const GLOBALS = ['bmlBrowserPlayTS', 'bmlBrowserPlayTSSection', 'bmlBrowserSetInvisible', 'bmlBrowserSetVisibleSize'];
  const clearGlobals = () => {
    for (const name of GLOBALS) delete window[name];
  };

  if (window.__e3WebBml) {
    try {
      window.__e3WebBml.dispose();
    } catch (e) {
      console.error('web-bml: dispose failed', e);
    }
  }
  if (typeof web_bml === 'undefined') {
    clearGlobals();
    console.error('web-bml: js/web_bml.js is not loaded');
    return;
  }

  // 動画が入っている要素
  const videoContainer = document.querySelector('.arib-video-container');
  // BMLが非表示になっているときに動画を前面に表示するための要素
  const invisibleVideoContainer = document.querySelector('.arib-video-invisible-container');
  // BML文書が入る要素
  const contentElement = document.querySelector('.data-broadcasting-browser-content');
  const remoteControl = document.querySelector('.remote-control');
  const receivingStatus = document.querySelector('.remote-control-receiving-status');
  const networkingStatus = document.querySelector('.remote-control-networking-status');
  if (!videoContainer || !invisibleVideoContainer || !contentElement) {
    clearGlobals();
    console.error('web-bml: video or content container not found');
    return;
  }

  // 旧RemoteControlと同じ表示
  const state = { url: '', loading: false, receiving: false, networkingPost: false, eventName: '' };
  const updateIndicator = () => {
    const indicator = remoteControl?.querySelector('.remote-control-indicator');
    if (indicator) indicator.textContent = state.url + (state.loading ? 'を読み込み中...' : '') + '\n' + (state.eventName ?? '番組名未取得');
    if (receivingStatus) receivingStatus.style.display = state.receiving ? '' : 'none';
    if (networkingStatus) networkingStatus.style.display = state.networkingPost ? '' : 'none';
  };
  const indicator = {
    setUrl(name, loading) { state.url = name; state.loading = loading; updateIndicator(); },
    setReceivingStatus(receiving) { state.receiving = receiving; updateIndicator(); },
    setNetworkingPostStatus(post) { state.networkingPost = post; updateIndicator(); },
    setNetworkingGetStatus() {},
    setEventName(eventName) { state.eventName = eventName; updateIndicator(); },
  };

  const bmlBrowser = new web_bml.BMLBrowser({
    containerElement: contentElement,
    mediaElement: videoContainer,
    indicator,
    fonts: {
      roundGothic: { source: "url('KosugiMaru-Regular.woff2'), local('MS Gothic')" },
      boldRoundGothic: { source: "url('KosugiMaru-Bold.woff2'), local('MS Gothic')" },
      squareGothic: { source: "url('Kosugi-Regular.woff2'), local('MS Gothic')" },
    },
    epg: {
      tune(originalNetworkId, transportStreamId, serviceId) {
        console.error('tune', originalNetworkId, transportStreamId, serviceId);
        return false;
      },
    },
    tunnelPointerToVideoPlaneEnabled: videoContainer.classList.contains('arib-video-container-tunnel-pointer'),
  });

  // リモコンのボタン (id="key<AribKeyCode>")
  const buttons = remoteControl ? [...remoteControl.querySelectorAll('button')] : [];
  const onButtonClick = e => {
    const m = /^key(\d+)$/.exec(e.currentTarget.id);
    if (!m) return;
    const keyCode = Number(m[1]);
    bmlBrowser.content.processKeyDown(keyCode);
    bmlBrowser.content.processKeyUp(keyCode);
  };
  for (const button of buttons) button.addEventListener('click', onButtonClick);

  let forceInvisible = false;
  let browserInvisible = true;
  let windowWidth = 0;
  let windowHeight = 0;
  let contentWidth = 0;
  let contentHeight = 0;

  const findVideo = () => videoContainer.querySelector('video') || videoContainer.querySelector('canvas');

  const onVisibleSizeChanged = () => {
    if (!forceInvisible && !browserInvisible && contentWidth > 0 && contentHeight > 0) {
      contentElement.style.width = windowWidth + 'px';
      contentElement.style.height = windowHeight + 'px';
      const s = Math.min(windowWidth / contentWidth, windowHeight / contentHeight);
      contentElement.style.transform = `translate(${(contentWidth * s + windowWidth) / 2 - contentWidth * s}px, ${(contentHeight * s + windowHeight) / 2 - contentHeight * s}px) scale(${s})`;
      contentElement.style.transformOrigin = '0px 0px';
    }
  };

  const onInvisibleChanged = () => {
    const video = findVideo();
    if (!forceInvisible && !browserInvisible) {
      invisibleVideoContainer.style.display = 'none';
      contentElement.style.display = 'block';
      onVisibleSizeChanged();
      videoContainer.style.width = '100%';
      videoContainer.style.height = '100%';
      if (video) {
        video.style.display = 'block';
        video.style.width = '100%';
        video.style.height = '100%';
      }
      const obj = bmlBrowser.getVideoElement();
      if (obj) obj.appendChild(videoContainer);
    } else {
      invisibleVideoContainer.style.display = '';
      contentElement.style.display = '';
      contentElement.style.transform = '';
      videoContainer.style.width = '';
      videoContainer.style.height = '';
      if (video) {
        video.style.display = '';
        video.style.width = '';
        video.style.height = '';
      }
      if (videoContainer.classList.contains('arib-video-container-prepend')) {
        // 先頭に挿入
        invisibleVideoContainer.insertBefore(videoContainer, invisibleVideoContainer.firstChild);
      } else {
        invisibleVideoContainer.appendChild(videoContainer);
      }
    }
  };

  // trueであればデータ放送の上に動画を表示させる非表示状態
  bmlBrowser.addEventListener('invisible', e => {
    browserInvisible = e.detail;
    onInvisibleChanged();
  });
  bmlBrowser.addEventListener('load', e => {
    contentWidth = e.detail.resolution.width;
    contentHeight = e.detail.resolution.height;
    onVisibleSizeChanged();
  });

  let lastPcr = -1;
  let tsReader = null;
  const onMessage = msg => bmlBrowser.emitMessage(msg);
  const getReader = () => tsReader ??= web_bml.decodeTS({ sendCallback: onMessage });
  // TSパケットにPCRを含まず引数で直接指定する場合
  const emitPcr = pcr => {
    if (pcr != null && pcr >= 0 && lastPcr !== pcr) {
      onMessage({ type: 'pcr', pcrBase: pcr, pcrExtension: 0 });
      lastPcr = pcr;
    }
  };

  // TSパケットを追加する
  window.bmlBrowserPlayTS = (data, pcr) => {
    emitPcr(pcr);
    getReader().push(data);
  };
  // PSI/SIセクションを追加する
  // 旧実装は戻り値を次回以降の同一入力の代わりに使えたが、新実装は常にundefinedを返す
  window.bmlBrowserPlayTSSection = (pid, section, pcr) => {
    emitPcr(pcr);
    getReader().pushSection(pid, section);
  };
  // BML画面を非表示にする。動画コンテナは非表示用の要素の下に戻る
  window.bmlBrowserSetInvisible = invisible => {
    forceInvisible = invisible;
    onInvisibleChanged();
  };
  // BML画面のサイズを指定する
  window.bmlBrowserSetVisibleSize = (width, height) => {
    windowWidth = width;
    windowHeight = height;
    onVisibleSizeChanged();
  };

  const handle = {
    dispose() {
      forceInvisible = true;
      onInvisibleChanged();
      for (const button of buttons) button.removeEventListener('click', onButtonClick);
      clearGlobals();
      if (window.__e3WebBml === handle) delete window.__e3WebBml;
      bmlBrowser.destroy();
    },
  };
  window.__e3WebBml = handle;
})();
