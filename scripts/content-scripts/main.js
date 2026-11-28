(async () => {
  'use strict'

  // MARK: - 動画プレイヤーの要素の取得

  const informationBar = await waitForSelector('[aria-label="動画プレイヤー"] > div:first-child')
  const controlBar = await waitForSelector(':has(> div > a > i[type|="comment"]):has(> div > a > i[type="theater-mode"])')
  const sourceVideo = /** @type {HTMLVideoElement} */ (await waitForSelector('video'))
  const sourceCanvas = /** @type {HTMLCanvasElement} */ (await waitForSelector('canvas'))
  const commentsVisibilityIcon = await waitForSelector('i[type|="comment"]')

  // MARK: - コメント可視状態の取得と設定

  let isCommentsVisible = commentsVisibilityIcon.getAttribute('type') === 'comment'

  // コメント可視状態アイコンを監視する
  new MutationObserver(() => {
    isCommentsVisible = commentsVisibilityIcon.getAttribute('type') === 'comment'

    // 再生停止中にコメントの可視状態が変化した場合もフレームが更新されるようにする
    refreshVideoFrame()
  }).observe(commentsVisibilityIcon, {
    attributes: true,
    attributeFilter: [ 'type' ]
  })

  // MARK: - 合成動画の作成と設定

  const { width, height } = sourceCanvas
  const informationBarHeight = 80

  const compositeCanvas = /** @type {HTMLCanvasElement} */ (html`<canvas width="${width}" height="${informationBarHeight + height}"></canvas>`)

  const context = compositeCanvas.getContext('2d', { alpha: false })

  const compositeVideo = /** @type {HTMLVideoElement} */ (html`<video muted></video>`)

  compositeVideo.srcObject = compositeCanvas.captureStream()
  compositeVideo.play()

  // PiP モードを開始できるように最初のフレームを描画しておく
  refreshVideoFrame()

  // MARK: - レイヤーの合成とアニメーションの処理

  /**
   * 運営コメントを描画する関数
   */
  function drawOfficialComment() {
    // インフォメーションバー
    context.fillStyle = '#333'
    context.fillRect(0, 0, width, informationBarHeight)

    const officialComment = informationBar.textContent.trim()

    if (officialComment && isCommentsVisible) {
      // テキスト
      context.fillStyle = 'white'
      context.textAlign = 'left'
      context.textBaseline = 'middle'
      context.font = 'bold 32px sans-serif'
      context.fillText(officialComment, 24, informationBarHeight / 2)
    }
  }

  /**
   * 動画のフレームを描画する関数
   */
  function drawVideoFrame() {
    context.clearRect(0, 0, compositeCanvas.width, compositeCanvas.height)
    context.drawImage(sourceVideo, 0, informationBarHeight, width, height)
    if (isCommentsVisible) context.drawImage(sourceCanvas, 0, informationBarHeight, width, height)
    drawOfficialComment()
  }

  // pauseVideo() で合成動画を停止したかどうか
  let isPausingVideo = false

  /**
   * 合成動画を停止する関数
   * すでに停止している場合は何もしない
   */
  function pauseVideo() {
    if (compositeVideo.paused) return

    isPausingVideo = true
    compositeVideo.pause()
  }

  /**
   * 動画のフレームを更新する関数
   * コメントレイヤーが描画された後に合成されるようにする
   */
  function refreshVideoFrame() {
    requestAnimationFrame(() => {
      drawVideoFrame()

      if (sourceVideo.paused) {
        compositeVideo.play()
        compositeVideo.requestVideoFrameCallback(() => {
          if (sourceVideo.paused) pauseVideo()
        })
      }
    })
  }

  let isAnimating = false

  /**
   * 映像レイヤーとコメントレイヤーを合成してアニメーションを再生する関数
   * PiP モードでない場合や映像レイヤーが再生されていない場合は終了する
   */
  function animate() {
    const isPictureInPicture = document.pictureInPictureElement === compositeVideo
    const isPlaying = !sourceVideo.paused && !sourceVideo.ended

    isAnimating = isPictureInPicture && isPlaying
    if (!isAnimating) return

    scheduler.postTask(() => requestAnimationFrame(animate))
    drawVideoFrame()
  }

  /**
   * アニメーションを開始する関数
   * すでに動いている場合は開始しない
   */
  function startAnimation() {
    if (isAnimating) return
    animate()
  }

  // MARK: - 動画のイベントリスナーの設定

  // 合成動画の再生状態を授業動画に合わせる
  sourceVideo.addEventListener('play', () => {
    compositeVideo.play()
    startAnimation()
  })

  // 流れるコメントが消えないように、フレームを更新せずに合成動画を停止する
  sourceVideo.addEventListener('pause', () => pauseVideo())

  // 再読み込みで授業動画が停止した場合も合成動画を停止する
  sourceVideo.addEventListener('emptied', () => refreshVideoFrame())

  // PiP ウィンドウを閉じて合成動画が停止した場合は授業動画も停止する
  compositeVideo.addEventListener('pause', () => {
    if (!isPausingVideo) sourceVideo.pause()
    isPausingVideo = false
  })

  // PiP の対象が常に合成動画になるようにする
  sourceVideo.addEventListener('enterpictureinpicture', () => compositeVideo.requestPictureInPicture())

  // 再生停止中にシーク操作をした場合もフレームが更新されるようにする
  sourceVideo.addEventListener('seeked', () => refreshVideoFrame())

  // 再生停止中に PiP モードを開始した場合もフレームが更新されるようにする
  compositeVideo.addEventListener('enterpictureinpicture', () => {
    refreshVideoFrame()
    startAnimation()
  })

  // MARK: - メディアセッションの設定

  /**
   * 授業動画の再生状態と再生位置を PiP ウィンドウのコントロールに反映する関数
   * アーカイブ授業の場合だけ操作を受け付ける
   */
  function updateMediaSession() {
    const isArchive = Number.isFinite(sourceVideo.duration)

    navigator.mediaSession.playbackState = sourceVideo.paused ? 'paused' : 'playing'
    navigator.mediaSession.setPositionState(isArchive ? {
      duration: sourceVideo.duration,
      playbackRate: sourceVideo.playbackRate,
      position: sourceVideo.currentTime
    } : {})
    navigator.mediaSession.setActionHandler('play', isArchive ? () => sourceVideo.play() : null)
    navigator.mediaSession.setActionHandler('pause', isArchive ? () => sourceVideo.pause() : null)
    navigator.mediaSession.setActionHandler('seekto', isArchive ? ({ seekTime }) => {
      sourceVideo.currentTime = seekTime
    } : null)
  }

  for (const type of [ 'play', 'pause', 'seeked', 'ratechange', 'durationchange' ]) {
    sourceVideo.addEventListener(type, () => updateMediaSession())
  }

  updateMediaSession()

  // MARK: - 音量の設定

  /**
   * 授業動画の音量とミュートを PiP ウィンドウのミュートボタンに反映する関数
   */
  function updateVolume() {
    if (document.pictureInPictureElement === compositeVideo) {
      compositeVideo.volume = sourceVideo.volume
      compositeVideo.muted = sourceVideo.muted
    }
  }

  sourceVideo.addEventListener('volumechange', () => updateVolume())
  compositeVideo.addEventListener('enterpictureinpicture', () => updateVolume())

  // PiP ウィンドウのミュートボタンで合成動画のミュートが切り替わった場合は授業動画も切り替える
  compositeVideo.addEventListener('volumechange', () => {
    sourceVideo.muted = compositeVideo.muted
  })

  // MARK: - PiP モード切替ボタンの作成と設定

  const pipButtonContainer = html`<div class="pip-button-container"></div>`
  const togglePipButton = html`
    <a class="pip-button">
      <!-- Bootstrap Icons | MIT License | https://github.com/twbs/icons/blob/main/LICENSE -->
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-pip" viewBox="0 0 16 16">
        <path d="M0 3.5A1.5 1.5 0 0 1 1.5 2h13A1.5 1.5 0 0 1 16 3.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 0 12.5v-9zM1.5 3a.5.5 0 0 0-.5.5v9a.5.5 0 0 0 .5.5h13a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-13z"/>
        <path d="M8 8.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v3a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5v-3z"/>
      </svg>
    </a>
  `

  togglePipButton.addEventListener('click', () => {
    document.pictureInPictureElement
      ? document.exitPictureInPicture()
      : compositeVideo.requestPictureInPicture()
  })

  pipButtonContainer.appendChild(togglePipButton)
  controlBar.appendChild(pipButtonContainer)
})()
