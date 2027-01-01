package dev.wut.browser.host

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.*
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private const val WP_SERVICE="com.wutflow.app.pool.bridge.WpCommandService"
private const val WP_CONSENT="com.wutflow.app.pool.bridge.WpRemoteConsentActivity"
private const val WP_DESCRIPTOR="com.wutflow.app.WP_COMMAND_V1"
private const val WP_LEASE="dev.wut.browser.WP_PAIRING_LEASE_V1"
private const val WP_SIGNER="8e57162c57f7ddecf4eb39de0cae6b0fa21798958b6a4766507e146542f6d717"
private const val WP_NOTICE=46170
private val wpRead=setOf("getStatus","getSchema","getProfile","getComparison","getBoard","getPracticeAction","getRecordingStatus","stop")
private val wpEdit=setOf("setParameters","preview","freezeSnapshot","replayShot","resetExperiment","saveExperiment",
    "movePracticeBall","aimPracticeCue","setPracticePower","startPracticeRecording","stopPracticeRecording","sendPracticeRecording")

@Suppress("DEPRECATION")
private fun wpTrusted(context:Context,uid:Int?=null):Boolean=runCatching {
    val pm=context.packageManager
    if(uid!=null&&(pm.getPackageUid(WUT_FLOW_PACKAGE,0)!=uid || pm.getPackagesForUid(uid)?.toList()!=listOf(WUT_FLOW_PACKAGE)))return false
    val p=pm.getPackageInfo(WUT_FLOW_PACKAGE,if(Build.VERSION.SDK_INT>=28)PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES)
    val signers=if(Build.VERSION.SDK_INT>=28)p.signingInfo?.apkContentsSigners else p.signatures
    signers?.map { sig->MessageDigest.getInstance("SHA-256").digest(sig.toByteArray()).joinToString(""){"%02x".format(it)} }==listOf(WP_SIGNER)
}.getOrDefault(false)

/** A private, one-use local notification handoff, not a receiver-controlled
 * Activity extra. Invoked only on the host main thread. */
internal object WpHostConsent {
    data class Pending(val ticket:String,val session:String,val device:String,val valid:()->Boolean,
                       val complete:(String?)->Unit)
    var pending:Pending?=null
    @Volatile var localConsentActive=false
    fun cancel(ticket:String){if(pending?.ticket==ticket)pending=null}
}
class WpHostConsentActivity:Activity(){
    private var request:WpHostConsent.Pending?=null
    override fun onCreate(state:Bundle?){
        super.onCreate(state)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        val selected=WpHostConsent.pending?.takeIf { it.ticket==intent.getStringExtra("ticket")&&it.valid() }
        if(selected==null||!wpTrusted(this)){finish();return}
        WpHostConsent.pending=null;request=selected
        WpHostConsent.localConsentActive=true
        if(state!=null){selected.complete(null);finish();return}
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent().setComponent(ComponentName(WUT_FLOW_PACKAGE,WP_CONSENT))
                .putExtra("sessionId",selected.session).putExtra("deviceId",selected.device),701)
        }catch(_:Exception){selected.complete(null);finish()}
    }
    @Deprecated("Activity result bridge uses WutFlow's explicit callingPackage contract.")
    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){
        super.onActivityResult(requestCode,resultCode,data)
        val p=request ?: return
        val scope=data?.getStringExtra("scope")?.takeIf { it=="READ"||it=="EXPERIMENT" }
        p.complete(scope.takeIf { requestCode==701&&resultCode==RESULT_OK&&p.valid()&&
            data?.getStringExtra("sessionId")==p.session&&data?.getStringExtra("deviceId")==p.device })
        WpHostConsent.localConsentActive=false;request=null;finish()
    }
    override fun onDestroy(){ request?.let{it.complete(null);WpHostConsent.localConsentActive=false};request=null;super.onDestroy() }
}

/** WP profile commands go through the same encrypted peer envelope as
 * app sharing, but use Binder instead of screenshot coordinates. */
internal class WpHostLab(private val context:Context) {
    private val main=Handler(Looper.getMainLooper())
    private class Session(val peer:String,val id:String,val app:String,val valid:()->Boolean,
                          val canEdit:Boolean,val ticket:String,val requestedUntil:Long,val approvalId:String?=null) {
        val automatic get()=approvalId!=null
        var scope:String?=null
        var until=0L
        var connection:ServiceConnection?=null
        var service:IBinder?=null
        var denied=false
        var lease:IBinder?=null
        var busy=false
        var granted=false
    }
    private var session:Session?=null
    private val stopped=mutableMapOf<String,String>()
    /** Only a local owner change of the app-sharing grant resets an explicit stop. */
    fun ownerChanged(peer:String?=null){
        if(peer==null)stopped.clear() else stopped.remove(peer)
        close(peer)
    }
    private fun pairedSession(peer:String,app:String,control:Boolean,approvalId:String,valid:()->Boolean):Session? {
        if(!control||stopped[peer]==approvalId||!wpTrusted(context)||!valid())return null
        current(peer,app)?.let{if(it.approvalId==approvalId)return it}
        if(session!=null)return null
        return Session(peer,PeerWire.token(),app,valid,true,PeerWire.token(),SystemClock.elapsedRealtime()+30*60_000L,approvalId).also{
            it.scope="EXPERIMENT";it.until=it.requestedUntil;session=it
        }
    }
    private fun report(s:Session?)=JSONObject().put("available",wpTrusted(context))
        .put("state",when {s==null->"CONSENT_REQUIRED";s.denied->"DENIED";s.scope==null->"PENDING_OWNER";else->"AUTHORIZED"})
        .put("scope",s?.scope?:JSONObject.NULL).put("paired",s?.automatic==true)
    private fun current(peer:String,app:String):Session? {
        val old=session ?: return null
        if(!old.valid()||SystemClock.elapsedRealtime()>=(if(old.scope==null)old.requestedUntil else old.until)){close();return null}
        return old.takeIf{it.peer==peer&&it.app==app}
    }
    fun close(peer:String?=null){
        val s=session ?: return
        if(peer!=null&&s.peer!=peer)return
        session=null;WpHostConsent.cancel(s.ticket)
        s.connection?.let { runCatching { context.unbindService(it) } }
        s.connection=null;s.service=null;s.lease=null
        context.getSystemService(NotificationManager::class.java)?.cancel(WP_NOTICE)
    }
    private fun request(peer:String, app:String, control:Boolean, valid:()->Boolean):JSONObject {
        if(!wpTrusted(context)||!valid())return JSONObject().put("state","NOT_AVAILABLE")
        val old=current(peer,app)
        if(old!=null&&!old.denied)return report(old)
        if(session!=null&&session!==old)return JSONObject().put("state","BUSY")
        close()
        val nm=context.getSystemService(NotificationManager::class.java) ?: return JSONObject().put("state","NOT_AVAILABLE")
        if(!nm.areNotificationsEnabled())return JSONObject().put("state","HOST_NOTIFICATIONS_REQUIRED")
        nm.createNotificationChannel(NotificationChannel("wp_lab_owner","WP Live Lab",NotificationManager.IMPORTANCE_DEFAULT))
        if(nm.getNotificationChannel("wp_lab_owner")?.importance==NotificationManager.IMPORTANCE_NONE)
            return JSONObject().put("state","HOST_NOTIFICATIONS_REQUIRED")
        val s=Session(peer,PeerWire.token(),app,valid,control,PeerWire.token(),SystemClock.elapsedRealtime()+300_000L)
        session=s
        WpHostConsent.pending=WpHostConsent.Pending(s.ticket,s.id,peer,{session===s&&s.valid()&&SystemClock.elapsedRealtime()<s.requestedUntil}) { scope->
            if(session===s && s.valid()) {
                s.denied=scope==null
                if(scope!=null){s.scope=if(s.canEdit)scope else "READ";s.until=SystemClock.elapsedRealtime()+30*60_000L}
                nm.cancel(WP_NOTICE)
            }
        }
        val open=PendingIntent.getActivity(context,WP_NOTICE,Intent(context,WpHostConsentActivity::class.java).putExtra("ticket",s.ticket),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        nm.notify(WP_NOTICE,Notification.Builder(context,"wp_lab_owner").setSmallIcon(android.R.drawable.ic_menu_manage)
            .setContentTitle("WP Live Lab • อนุญาตเครื่องที่จับคู่")
            .setContentText("แตะเพื่อยืนยันใน WutFlow · ${peer.take(10)}").setContentIntent(open).setAutoCancel(true).build())
        return report(s)
    }
    private fun lease(s:Session):IBinder=object:Binder(){
        override fun onTransact(code:Int,data:Parcel,reply:Parcel?,flags:Int):Boolean {
            if(code==IBinder.INTERFACE_TRANSACTION){reply?.writeString(WP_LEASE);return true}
            if(code!=IBinder.FIRST_CALL_TRANSACTION||reply==null)return false
            var ok=false
            try {
                if(!wpTrusted(context,Binder.getCallingUid()))throw SecurityException()
                data.enforceInterface(WP_LEASE)
                val sid=data.readString();val peer=data.readString();val scope=data.readString();val expiry=data.readLong()
                require(data.dataAvail()==0)
                val latch=CountDownLatch(1)
                val answer=java.util.concurrent.atomic.AtomicBoolean(false)
                val verify=Runnable {
                    try{answer.set(session===s&&s.valid()&&s.id==sid&&s.peer==peer&&
                        s.scope!=null&&(scope=="READ"||scope=="EXPERIMENT"&&s.scope=="EXPERIMENT"&&s.canEdit||scope=="PAIRED_EXPERIMENT"&&s.automatic&&s.scope=="EXPERIMENT"&&s.canEdit)&&
                        SystemClock.elapsedRealtime()<s.until&&System.currentTimeMillis()<expiry)}
                    finally{latch.countDown()}
                }
                if(Looper.myLooper()==Looper.getMainLooper())verify.run()else main.post(verify)
                ok=latch.await(1000,TimeUnit.MILLISECONDS)&&answer.get()
            }catch(_:Exception){}
            reply.writeNoException();reply.writeInt(if(ok)1 else 0);return true
        }
    }
    private suspend fun bind(s:Session):IBinder {
        s.service?.takeIf{it.isBinderAlive}?.let{return it}
        require(session===s&&s.valid()&&wpTrusted(context))
        s.connection?.let { runCatching{context.unbindService(it)} };s.connection=null;s.service=null;s.granted=false
        val result=CompletableDeferred<IBinder>()
        val conn=object:ServiceConnection{
            override fun onServiceConnected(name:ComponentName?,service:IBinder?){
                if(session===s&&s.connection===this&&service!=null&&wpTrusted(context)){
                    s.service=service;result.complete(service)
                }else result.completeExceptionally(IllegalStateException("WP unavailable"))
            }
            override fun onServiceDisconnected(name:ComponentName?){if(s.connection===this){s.service=null;s.granted=false}}
            override fun onNullBinding(name:ComponentName?){result.completeExceptionally(IllegalStateException("WP not ready"))}
            override fun onBindingDied(name:ComponentName?){if(s.connection===this){s.service=null;s.granted=false}}
        }
        s.connection=conn
        if(!context.bindService(Intent().setComponent(ComponentName(WUT_FLOW_PACKAGE,WP_SERVICE)),conn,Context.BIND_AUTO_CREATE)){
            s.connection=null;throw IllegalStateException("WP not ready")
        }
        return try{withTimeout(2500){result.await()}}catch(e:Exception){
            if(s.connection===conn){runCatching{context.unbindService(conn)};s.connection=null;s.service=null};throw e
        }
    }
    // Every call is already authenticated and scoped to a live AppShare
    // by PrivateHost. Recheck after each suspension and before forwarding.
    suspend fun execute(peer:String,app:String,body:JSONObject,control:Boolean,approvalId:String?,valid:()->Boolean):JSONObject{
        require(valid())
        if(stopped[peer]!=null&&stopped[peer]==approvalId)return JSONObject().put("state","STOPPED_ON_HOST").put("ok",false)
        // New hosts no longer send a second owner-consent notification. The same
        // local QR/app-sharing grant must explicitly include WP experiments.
        if(approvalId==null)return JSONObject().put("state","PAIR_PERMISSION_REQUIRED").put("ok",false)
        when(body.optString("labAction")){
            "status","authorize"->return report(pairedSession(peer,app,control,approvalId,valid))
            "command"->Unit
            else->throw HostRejection("denied")
        }
        val s=pairedSession(peer,app,control,approvalId,valid) ?: return report(null)
        val scope=s.scope ?: return report(s)
        require(!s.automatic||s.approvalId==approvalId)
        val command=body.getString("command")
        require(command in wpRead||command in wpEdit)
        require(command !in wpEdit||scope=="EXPERIMENT"&&s.canEdit&&control)
        val id=body.getString("requestId")
        require(id.matches(Regex("[A-Za-z0-9._:-]{1,128}")))
        val revision=body.get("expectedRevision")
        require(revision is Int||revision is Long)
        val args=body.getJSONObject("args")
        if(s.busy)return JSONObject().put("status","BUSY").put("ok",false)
        s.busy=true
        try {
            val endpoint=bind(s)
            require(session===s&&s.valid()&&wpTrusted(context))
            val payload=JSONObject().put("version",1).put("gameId","pool").put("sessionId",s.id).put("deviceId",s.peer)
                .put("requestId",id).put("command",command).put("expectedRevision",revision)
                .put("expiryMs",System.currentTimeMillis()+12_000).put("args",args)
            require(payload.toString().toByteArray().size<=32768)
            val token=s.lease?:lease(s).also{s.lease=it}
            if(s.automatic&&!s.granted){
                val grantReply=withContext(Dispatchers.IO){
                    val input=Parcel.obtain();val out=Parcel.obtain()
                    try{
                        input.writeInterfaceToken(WP_DESCRIPTOR);input.writeString(s.id);input.writeString(s.peer);input.writeString(s.approvalId)
                        input.writeLong(System.currentTimeMillis()+12_000L);input.writeStrongBinder(token)
                        if(!endpoint.transact(IBinder.FIRST_CALL_TRANSACTION+2,input,out,0))
                            JSONObject().put("status","UPDATE_WUTFLOW_REQUIRED").put("ok",false)
                        else {out.readException();JSONObject(requireNotNull(out.readString()))}
                    }finally{input.recycle();out.recycle()}
                }
                require(session===s&&s.valid())
                if(!grantReply.optBoolean("ok")){
                    val code=grantReply.optString("status")
                    if(code=="OWNER_REVOKED"){stopped[peer]=approvalId;close(peer)}
                    else if(code=="NOT_AUTHORIZED"){close(peer);return JSONObject().put("status","RECONNECTING").put("ok",false)}
                    return grantReply
                }
                s.granted=true
            }
            val reply=withContext(Dispatchers.IO){
                val input=Parcel.obtain();val out=Parcel.obtain()
                try{
                    input.writeInterfaceToken(WP_DESCRIPTOR);input.writeString(payload.toString());input.writeStrongBinder(token)
                    check(endpoint.transact(IBinder.FIRST_CALL_TRANSACTION,input,out,0));out.readException()
                    val data=requireNotNull(out.readString())
                    require(data.toByteArray().size<=208*1024)
                    JSONObject(data)
                }finally{input.recycle();out.recycle()}
            }
            require(session===s&&s.valid())
            require(reply.optString("requestId")==id&&reply.optInt("version")==1&&reply.optString("gameId")=="pool")
            val code=reply.optString("status")
            if(command=="stop"&&reply.optBoolean("ok")||code=="OWNER_REVOKED"){
                stopped[peer]=approvalId;close(peer)
            }else if(code=="NOT_AUTHORIZED"||code=="EXPIRED"){
                // A Binder/service/observer restart is not an owner revocation.
                // Re-authenticate on the next command, never replay a mutation.
                close(peer)
                return JSONObject().put("status","RECONNECTING").put("ok",false)
            }
            return reply
        }catch(e:kotlinx.coroutines.CancellationException){throw e}
        catch(_:Exception){return JSONObject().put("status","NOT_READY").put("ok",false)}
        finally{s.busy=false}
    }
}
