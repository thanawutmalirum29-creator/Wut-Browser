package dev.wut.browser.host

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** Only an approved receiver can list the apps picked by the owner. */
internal class AppShare(
    val owner: String,
    private val apps: Map<String, String>,
    private val control: Boolean,
    private val windows: AppWindows,
    remembered: Boolean,
    private val now: () -> Long,
    val ownerSelection: String? = null,
    private val tabs: Map<String,String> = emptyMap(),
    val typing: Boolean = false,
    private val packages: Map<String, String> = emptyMap(),
    private val wpLabApproved: Boolean = false,
    val wpApprovalId:String?=null,
) {
    constructor(owner: String, apps: Map<String,String>, control: Boolean, windows: AppWindows, now: () -> Long) :
        this(owner, apps, control, windows, false, now)
    private val lease = PeerWire.token()
    private val ids = apps.keys.associateBy { PeerWire.token() }
    private val expires = if (remembered) Long.MAX_VALUE else now() + 30 * 60_000
    // The accessibility path owns one foreground window. Native endpoints
    // each own their stream, in-flight capture and two consumable frame tokens.
    private val streams = mutableMapOf<String, Stream>()
    private var stopped = false
    val active: Boolean get() = !stopped && now() < expires && windows.ready &&
        (!fullDisplay || now()-fullLastUsed<90_000)
    val native get() = windows.independent
    val fullDisplay get() = windows.fullDisplay
    val fullMode get() = windows.fullMode
    private var fullLastUsed=now()
    val mode get() = if (control) "control" else "view"
    val requestedApp get() = streams[""]?.requestedApp
    private var video: AppScreenVideo? = null
    private var videoPackage: String? = null
    private var videoBegan=0L
    private var videoUsed=0L
    private var videoStarted=false
    private var fullVideoRevision=-1L
    // Called only by the local host consent flow, never by a peer command.
    val videoTarget get() = streams[""]?.takeIf { it.supportsVideo }?.requestedApp
    val videoActive get() = video?.closed == false
    var videoStatus="not-started"
        private set
    fun noteVideoStatus(reason:String){videoStatus=reason}
    fun attachFullVideo(feed:AppScreenVideo):Boolean {
        if(!fullDisplay || fullMode!="video" || !active || feed.closed)return false
        video=feed;videoPackage=FULL_DISPLAY_KEY
        videoBegan=now();videoUsed=now();videoStarted=false;fullVideoRevision=-1;videoStatus="starting"
        return true
    }
    fun attachVideo(pkg:String, feed:AppScreenVideo):Boolean {
        if (!active || native || videoTarget != pkg || feed.closed) return false
        stopVideo()
        videoPackage=pkg
        video=feed
        videoBegan=now();videoUsed=now();videoStarted=false;videoStatus="starting"
        return true
    }
    fun stopVideo(reason:String="stopped") {
        val old=video
        video=null
        videoPackage=null
        videoStarted=false
        old?.close()
        if(old!=null)videoStatus=reason
    }
    fun expireVideo() {
        if(fullDisplay && (!active || now()-fullLastUsed>=90_000)){stop();return}
        if(video==null)return
        when {
            !active -> stopVideo("permission-ended")
            now()-videoBegan>=30*60_000 -> stopVideo("session-limit")
            now()-videoUsed>=(if(fullDisplay)90_000 else 20_000) -> stopVideo("viewer-idle")
            !fullDisplay && videoStarted && videoPackage?.let(windows::videoEligible)!=true -> stopVideo("game-hidden")
        }
    }
    private fun videoEligibleNow(pkg:String,feed:AppScreenVideo):Boolean {
        expireVideo()
        if(video!==feed||feed.closed)return false
        videoUsed=now()
        if(WpHostConsent.localConsentActive){videoStarted=false;feed.buffer.discardFrames();fullVideoRevision=-1;return false}
        if(!windows.videoEligible(pkg)){
            if(fullDisplay){videoStarted=false;feed.buffer.discardFrames();fullVideoRevision=-1}
            return false
        }
        if(fullDisplay && fullVideoRevision!=windows.fullRevision){
            // Dispose all old output before accepting a new window. Same
            // projection only; do not replay queued frames from private UI.
            fullVideoRevision=windows.fullRevision
            if(!feed.resetForDisplayChange())return false
            videoStarted=false
        }
        if(fullDisplay&&!feed.refreshStaticOutput())return false
        if(!videoStarted){
            videoStarted=true;videoStatus="active"
            // Discard the consent/settings transition. Only a fresh keyframe
            // after the game is confirmed foreground may begin the remote view.
            feed.buffer.discardFrames()
            feed.requestKey()
        }
        return true
    }

    // A request is an expiring note in the owner's UI. The receiver cannot
    // specify a package or profile, trigger provisioning or change a grant.
    private var requestedKey: String? = null
    private var requestedUntil = 0L
    private var nextRequest = 0L
    private val pending get() = requestedKey?.takeIf { now() < requestedUntil && active }
    val screenRequest get() = pending?.let { if (native) packages[it] else it }
    fun declineScreen() { requestedKey = null }

    private inner class Stream {
        private var streamUntil = 0L
        private var selected: String? = null
        private var stream: String? = null
        fun wpLabSelected(pkg:String)=selected==pkg&&stream!=null&&now()<streamUntil&&active
        fun wpLabStream(pkg:String,key:String):Boolean {
            if(!wpLabSelected(pkg)||stream!=key)return false
            streamUntil=minOf(expires,now()+90_000)
            if(fullDisplay)fullLastUsed=now()
            return true
        }
        fun pauseForConsent(){invalidate()}
        var supportsVideo = false
            private set
        // Local owner UI only. Never expose package names in a peer response.
        val requestedApp get() = selected?.takeIf { stream != null && now() < streamUntil && active }
        // A new screenshot can reach the host while the receiver is still touching
        // the previous image. Accept those two frames only, and consume both together.
        private var frames = emptyList<AppImage>()
        private var revision = 0
        private fun invalidate() {
            revision++
            frames = emptyList()
        }
        // Older receivers know only the 10 FPS independent-window cap.
        // The newer independent JPEG source can request its actual 15 FPS
        // ceiling without imposing an arbitrary lower limit.
        private var maxFps = if (native) 10 else 3
        private var maxEdgeLimit = 960
        private var nextCapture = 0L
        private var capturing = false
        suspend fun dispatch(pkg: String, action: String, body: JSONObject, req: PeerGrants.Request, grants: PeerGrants): JSONObject {
            if (action == "open") {
                if (!native && !fullDisplay) stopVideo("receiver-reopened")
                supportsVideo=body.optBoolean("continuousVideo")
                if(fullDisplay && fullMode=="video")require(supportsVideo && video?.closed==false)
                invalidate()
                stream = null
                if (control && !fullDisplay) windows.open(pkg)
                selected = pkg
                maxFps = if (fullDisplay) 15 else if (native) (if (body.optBoolean("performanceV2")) 15 else 10) else 3
                maxEdgeLimit = if (fullDisplay) windows.maxEdge else if (native && body.optBoolean("performanceV2")) 720 else 960
                stream = PeerWire.token()
                streamUntil = minOf(expires, now() + 90_000)
                if(fullDisplay){
                    fullLastUsed=now()
                    // Reopening the same consent invalidates the previous
                    // receiver stream and starts at a newly encoded frame.
                    videoStarted=false;fullVideoRevision=-1
                }
                return JSONObject().put("stream", stream).put("maxEdge",maxEdgeLimit).put("maxFps",maxFps)
            }
            require(selected == pkg && body.getString("stream") == stream)
            if (action == "leave") {
                if(fullDisplay){stop();return JSONObject()}
                if (!native) stopVideo()
                invalidate()
                stream = null
                if (!native) windows.end()
                return JSONObject()
            }
            require(now() < streamUntil)
            if(fullDisplay){
                fullLastUsed=now()
                streamUntil=minOf(expires,now()+90_000)
            }
            if (action == "input" || action == "navigate") {
                require(control)
                val frame = requireNotNull(frames.firstOrNull { it.token == body.getString("frame") })
                require(now() - frame.time in 0..4500)
                if(action=="navigate"){
                    require(fullDisplay && body.optString("kind") in setOf("home","back"))
                    invalidate();return JSONObject().put("accepted",windows.navigate(pkg,frame,body.getString("kind")))
                }
                if (body.optString("kind") == "text") {
                    val editor = frame.editor
                    require(editor != null && editor == body.getString("editor"))
                    val text = body.get("text") as String
                    require(text.length <= 512 && text.none { it.isISOControl() })
                    invalidate()
                    return JSONObject().put("accepted", windows.write(pkg, frame, text))
                }
                val touch = AppTouch.parse(body)
                invalidate()
                return JSONObject().put("accepted", windows.act(pkg,frame,touch))
            }
            val activeVideo=video?.takeIf { supportsVideo && videoPackage==pkg && !it.closed }
            if(action=="videoStop"){
                if(activeVideo!=null && (!body.has("videoGrant") || body.optString("videoGrant")==activeVideo.grant)){stopVideo("receiver-stopped");invalidate()}
                return JSONObject()
            }
            if (action == "videoFrames" || action == "videoAnchor" || action == "videoQuality") {
                val feed=activeVideo ?: throw HostRejection("gone")
                if (!videoEligibleNow(pkg,feed)) {
                    if(!videoStarted && video===feed && !feed.closed){invalidate();return JSONObject().put("state","wait").put("reason",if(fullDisplay)"display-private" else "capture-busy").put("retryMs",100)}
                    stopVideo(); invalidate(); throw HostRejection("gone")
                }
                streamUntil=minOf(expires,now()+90_000)
                if(action=="videoQuality"){
                    val edge=body.getInt("edge")
                    val rate=body.getInt("fps")
                    require(edge in listOf(640,960,1280,1920) && rate in listOf(15,30,60))
                    invalidate()
                    val ok=feed.change(edge,rate)
                    grants.authorize(req);requireLive()
                    if(feed!==video || feed.closed)throw HostRejection("gone")
                    return JSONObject().put("accepted",ok).put("width",feed.plan.width).put("height",feed.plan.height)
                        .put("fps",feed.plan.fps).put("requestedEdge",feed.requestedEdge).put("requestedFps",feed.requestedRate)
                }
                if (action=="videoFrames") {
                    val cursor=body.optLong("after",0L)
                    require(cursor>=0)
                    val generation=feed.epoch
                    val windowRevision=windows.fullRevision
                    val videoPlan=feed.plan
                    val codec=feed.buffer.codec
                        ?: return JSONObject().put("state","wait").put("retryMs",25)
                    val batch=feed.buffer.read(cursor)
                    if(batch.needKey)feed.requestKey()
                    val out=withContext(Dispatchers.Default) {
                        val units=JSONArray()
                        batch.units.forEach { part -> units.put(JSONObject()
                            .put("sequence",part.sequence).put("ptsUs",part.ptsUs).put("key",part.key)
                            .put("data",Base64.encodeToString(part.bytes,Base64.NO_WRAP))) }
                        JSONObject().put("state","ready").put("codec",codec).put("epoch",generation)
                            .put("width",videoPlan.width).put("height",videoPlan.height).put("fps",videoPlan.fps)
                            .put("reset",batch.reset).put("units",units).put("retryMs",if(batch.units.isEmpty())20 else 0)
                    }
                    grants.authorize(req); requireLive()
                    if(WpHostConsent.localConsentActive || fullDisplay && (windowRevision!=windows.fullRevision||!windows.videoEligible(pkg))){
                        videoStarted=false;fullVideoRevision=-1;feed.buffer.discardFrames();invalidate()
                        return JSONObject().put("state","wait").put("reason","display-private").put("retryMs",100)
                    }
                    if (feed!==video || feed.closed || !windows.videoEligible(pkg)) {
                        stopVideo();invalidate();throw HostRejection("gone")
                    }
                    if(feed.epoch!=generation)return JSONObject().put("state","wait").put("retryMs",25)
                    return out
                }
                require(control)
                if(capturing)return JSONObject().put("state","wait")
                capturing=true
                val before=revision
                try{
                    // Mint a touch anchor only from a successful approved
                    // window screenshot. It is not the displayed video and
                    // these pixels never leave the host.
                    val frame=windows.capture(pkg,144)
                    grants.authorize(req);requireLive()
                    if(WpHostConsent.localConsentActive||fullDisplay&&!windows.videoEligible(pkg)){invalidate();return JSONObject().put("state","wait")}
                    if(feed!==video || feed.closed || !windows.videoEligible(pkg))throw HostRejection("gone")
                    if(frame==null || revision!=before){
                        invalidate()
                        return JSONObject().put("state","wait")
                    }
                    val previous=frames.firstOrNull()?.takeIf {
                        it.window==frame.window && it.layer==frame.layer && it.width==frame.width && it.height==frame.height &&
                        it.left==frame.left && it.top==frame.top && it.overlays==frame.overlays && now()-it.time in 0..4500
                    }
                    frames=listOfNotNull(frame.copy(jpeg=""),previous)
                    return JSONObject().put("state","ready").put("frame",frame.token)
                        .put("left",frame.left).put("top",frame.top).put("width",frame.width).put("height",frame.height)
                        .put("displayWidth",feed.sourceWidth).put("displayHeight",feed.sourceHeight)
                         .put("frameAgeMs",(now()-frame.time).coerceIn(0L,4500L))
                }finally{capturing=false}
            }
            require(action == "frame")
            if(fullDisplay && fullMode=="video" && (activeVideo==null||body.optBoolean("snapshotOnly")||body.optString("rejectedVideoGrant")==activeVideo.grant)){stop();return JSONObject().put("state","hidden").put("reason","projection-ended")}
            if(activeVideo!=null && !body.optBoolean("snapshotOnly") && body.optString("rejectedVideoGrant")!=activeVideo.grant){
                if(!videoEligibleNow(pkg,activeVideo)){
                    if(!videoStarted && video===activeVideo && !activeVideo.closed)
                        return JSONObject().put("state","wait").put("reason",if(fullDisplay)"display-private" else "capture-busy").put("retryMs",100)
                    stopVideo();invalidate();return JSONObject().put("state","hidden").put("reason","background")
                }
                return JSONObject().put("state","video").put("videoGrant",activeVideo.grant).put("width",activeVideo.plan.width)
                    .put("height",activeVideo.plan.height).put("fps",activeVideo.plan.fps)
                    .put("requestedEdge",activeVideo.requestedEdge).put("requestedFps",activeVideo.requestedRate)
            }
            val maxEdge = if (body.has("maxEdge")) body.get("maxEdge") as Int else maxEdgeLimit
            require(maxEdge in listOf(144,240,360,480,720,960) && maxEdge <= maxEdgeLimit)
            // Older clients retain the original 2 FPS ceiling. Only an approved
            // stream can request a faster rate; Android window capture has a
            // stricter minimum interval than independent native surfaces.
            val fps = if (body.has("fps")) body.get("fps") as Int else 2
            require(fps in 1..maxFps)
            if (fullDisplay && !windows.videoEligible(pkg)) {
                // An unapproved/sensitive foreground must not be exposed or
                // controlled. Local owner can restart a fresh consent.
                invalidate();return JSONObject().put("state","hidden").put("reason","display-private")
            }
            if (capturing || now() < nextCapture)
                return JSONObject().put("state","wait").put("retryMs",(nextCapture-now()).coerceIn(50L,1000L))
            capturing = true
            val current = stream
            val beforeCapture = revision
            try {
                nextCapture = now() + maxOf(if (native || fullDisplay) 67L else 334L, (1000L + fps - 1) / fps)
                val began = now()
                val frame = windows.capture(pkg,maxEdge)
                val captureMs = (now()-began).coerceIn(0L,4500L)
                grants.authorize(req)
                requireLive()
                require(current == stream)
                if(WpHostConsent.localConsentActive){invalidate();return JSONObject().put("state","wait").put("reason","local-consent").put("retryMs",300)}
                if(fullDisplay && !windows.videoEligible(pkg)){invalidate();return JSONObject().put("state","hidden").put("reason","display-private")}
                if (frame == null) {
                    invalidate()
                    if(fullDisplay && windows.videoEligible(pkg))return JSONObject().put("state","wait").put("reason","capture-busy").put("retryMs",150)
                    // A rate-limited or temporarily unstable but still approved
                    // window is not a hidden/protected window. The receiver may
                    // show its last authorized image until its original expiry,
                    // but the old frame token must not authorize a new touch.
                    if (windows.captureTemporary && !windows.protectedWindow)
                        return JSONObject().put("state","wait").put("reason","capture-busy")
                            .put("retryMs",(nextCapture-now()).coerceIn(100L,500L)).put("captureMs",captureMs)
                    return JSONObject().put("state","hidden")
                        .put("reason", if (windows.protectedWindow) "protected" else "background")
                }
                if (revision != beforeCapture) return JSONObject().put("state","wait")
                if (control && frame.editor != null && body.optBoolean("keyboard"))
                    windows.useReceiverKeyboard(pkg, frame.editor)
                val previous = frames.firstOrNull()?.takeIf {
                    it.window == frame.window && it.layer == frame.layer && it.width == frame.width && it.height == frame.height &&
                        it.left == frame.left && it.top == frame.top && it.overlays == frame.overlays && now() - it.time in 0..4500
                }
                frames = listOfNotNull(frame.copy(jpeg = ""), previous)
                streamUntil = minOf(expires, now() + 90_000)
                return JSONObject().put("state","ready").put("jpeg",frame.jpeg).put("frame",frame.token)
                    .put("editor", frame.editor?.takeIf { control }).put("captureMs", captureMs)
                    .put("overlayCount", if (fullDisplay) 0 else frame.overlays.size)
                    .put("videoStatus",if(supportsVideo)videoStatus else "receiver-unsupported")
                    .put("frameAgeMs",(now()-frame.time).coerceIn(0L,4500L))
            } finally { capturing = false }
        }
    }

    fun stop() {
        stopVideo()
        if (!stopped) windows.end()
        stopped = true
        streams.clear()
    }

    val wpLabOwnerApproved get()=wpLabApproved && wpApprovalId!=null && control && !native && !fullDisplay && POOL_PACKAGE in apps && WUT_FLOW_PACKAGE in apps
    private fun supportsWpLab(pkg:String)=!native && (fullDisplay || pkg==POOL_PACKAGE && WUT_FLOW_PACKAGE in apps)
    fun wpLabLeaseValid(app:String,leaseId:String):Boolean {
        val pkg=ids[app] ?: return false
        return active&&lease==leaseId&&supportsWpLab(pkg)&&streams[""]?.wpLabSelected(pkg)==true
    }
    fun wpLabRequest(req:PeerGrants.Request,grants:PeerGrants):Boolean {
        grants.authorize(req);requireLive()
        val body=req.body
        require(!req.paired && owner==req.device.handle && body.getString("host")==grants.id)
        val pkg=requireNotNull(ids[body.getString("app")])
        require(wpLabLeaseValid(body.getString("app"),body.getString("lease")))
        require(streams[""]?.wpLabStream(pkg,body.getString("stream"))==true)
        return control
    }
    private fun requireLive() {
        if (!active) { stop(); throw HostRejection("denied") }
    }

    suspend fun execute(req: PeerGrants.Request, grants: PeerGrants, save: suspend () -> Unit): JSONObject {
        grants.authorize(req)
        requireLive()
        val body = req.body
        require(!req.paired && owner == req.device.handle && body.getString("host") == grants.id)
        val action = body.getString("action")
        if(WpHostConsent.localConsentActive && action!="list"){
            streams.values.forEach{it.pauseForConsent()}
            video?.buffer?.discardFrames()
            if(action in setOf("frame","videoFrames","videoAnchor"))return JSONObject().put("state","wait").put("reason","local-consent").put("retryMs",300)
            if(action in setOf("input","navigate"))return JSONObject().put("accepted",false)
            throw HostRejection("denied")
        }
        if (action == "list") {
            val rows = JSONArray()
            val request = pending
            ids.forEach { (id, pkg) ->
                val target = if (native) packages[pkg] else pkg
                rows.put(JSONObject().put("id", id).put("name", apps.getValue(pkg)).put("tab", tabs[pkg])
                    .put("wpLab",supportsWpLab(pkg)).put("fullDisplay",fullDisplay).put("fullMode",if(fullDisplay)fullMode else null)
                    .put("group", target?.let { PeerWire.hash("wut-game|${grants.routeKey}|$owner|$it") })
                    .put("pending", request == pkg)
                    .put("canRequest", !fullDisplay && control && target != null && request == null && now() >= nextRequest))
            }
            return JSONObject().put("independent", native).put("lease", lease).put("mode", mode).put("apps", rows)
        }
        require(body.getString("lease") == lease)
        val pkg = requireNotNull(ids[body.getString("app")])
        if (action == "requestScreen") {
            require(!fullDisplay && control && (!native || pkg in packages))
            if (pending != pkg) {
                require(pending == null && now() >= nextRequest)
                grants.protect(req)
                save()
                grants.authorize(req)
                requireLive()
                require(pending == null && now() >= nextRequest)
                requestedKey = pkg
                requestedUntil = now() + 5 * 60_000
                nextRequest = now() + 60_000
            }
            return JSONObject().put("pending", true)
        }
        if (action == "open" || action == "input" || action == "navigate" || action == "leave") {
            grants.protect(req)
            save()
            grants.authorize(req)
            requireLive()
        }
        val key = if (native) pkg else ""
        return streams.getOrPut(key) { Stream() }.dispatch(pkg, action, body, req, grants)
    }
}

internal data class AppImage(
    val window: Int, val width: Int, val height: Int, val time: Long,
    val jpeg: String, val token: String = PeerWire.token(), val left: Int = 0, val top: Int = 0,
    val editor: String? = null, val generation: Long = 0, val overlays: List<OverlayStamp> = emptyList(), val layer: Int = 0
)

internal const val FULL_DISPLAY_KEY = "wut-full-display-session"

internal interface AppWindows {
    val fullDisplay: Boolean get() = false
    val fullMode: String get() = ""
    val fullRevision: Long get() = 0
    val maxEdge: Int get() = 960
    val independent: Boolean get() = false
    fun end() {}
    fun useReceiverKeyboard(pkg: String, key: String) {}
    suspend fun write(pkg: String, frame: AppImage, text: String): Boolean = false
    val ready: Boolean
    val protectedWindow: Boolean get() = false
    val captureTemporary: Boolean get() = false
    fun videoEligible(pkg:String):Boolean = false
    fun open(pkg: String)
    suspend fun navigate(pkg:String,frame:AppImage,kind:String):Boolean = false
    suspend fun capture(pkg: String, maxEdge: Int): AppImage?
    suspend fun act(pkg: String, frame: AppImage, touch: AppTouch): Boolean
}

internal data class AppTouch(val x: Double, val y: Double, val kind: String,
                             val endX: Double, val endY: Double) {
    companion object {
        fun parse(body: JSONObject): AppTouch {
            fun coordinate(key: String) = body.getDouble(key).also { require(it >= 0 && it < 1) }
            val kind = body.getString("kind")
            require(kind in setOf("tap","hold","forward","backward","drag"))
            val x = coordinate("x")
            val y = coordinate("y")
            val moves = kind != "tap" && kind != "hold"
            val end = moves && (kind == "drag" || body.has("endX") || body.has("endY"))
            return AppTouch(x,y,kind,if (end) coordinate("endX") else x,if (end) coordinate("endY") else y)
        }
    }
}
