package dev.wut.browser.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.Canvas
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

/** The image is only a viewer. Parameter commands use the existing paired
 * host route, never screen touch coordinates or frame tokens. */
@Composable
internal fun WpLiveLabReceiver(
    picture:Bitmap?,th:Boolean,request:suspend (JSONObject)->JSONObject,close:()->Unit
){
    fun t(en:String,thai:String)=if(th)thai else en
    val scope=rememberCoroutineScope()
    var status by remember{mutableStateOf(t("Check access","ตรวจสิทธิ์"))}
    var permission by remember{mutableStateOf("")}
    var revision by remember{mutableLongStateOf(-1)}
    var ready by remember{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var schema by remember{mutableStateOf<List<JSONObject>>(emptyList())}
    var values by remember{mutableStateOf(JSONObject())}
    var filter by remember{mutableStateOf("")}
    var selected by remember{mutableStateOf("")}
    var draft by remember{mutableStateOf("")}
    var result by remember{mutableStateOf("")}
    var previewData by remember{mutableStateOf<JSONObject?>(null)}
    var shot by remember{mutableStateOf("")}
    var shots by remember{mutableStateOf<List<String>>(emptyList())}
    var expanded by remember{mutableStateOf(true)}
    val requestNow by rememberUpdatedState(request)
    val selectedRow=schema.firstOrNull{it.optString("id")==selected}
    val editable=ready&&permission=="EXPERIMENT"&&!busy
    suspend fun command(action:String,args:JSONObject=JSONObject(),expected:Long=revision):JSONObject {
        val r=requestNow(JSONObject().put("labAction","command").put("command",action)
            .put("requestId",UUID.randomUUID().toString()).put("expectedRevision",expected).put("args",args))
        if(r.has("appliedRevision")&&!r.isNull("appliedRevision"))revision=r.getLong("appliedRevision")
        status=r.optString("status",r.optString("state","NOT_READY"))+" · rev "+revision
        if(r.optString("status") in setOf("NOT_AUTHORIZED","STALE_REVISION"))ready=false
        return r
    }
    fun profile(p:JSONObject){
        values=p.optJSONObject("parameters")?:JSONObject()
        draft=values.opt(selected)?.toString().orEmpty()
        result="WP "+p.optString("model")+" · "+p.optString("origin")+" · "+p.optLong("profileRevision")
    }
    suspend fun refresh(){
        val r=requestNow(JSONObject().put("labAction","status"))
        status=when(r.optString("state")){
            "PAIR_PERMISSION_REQUIRED"->t("Enable WP setup for the paired device on host","เปิด ตั้งค่า WP ครบชุด ให้เครื่องที่จับคู่บนโฮสต์")
            "STOPPED_ON_HOST"->t("Owner stopped tuning","เจ้าของหยุดจูนแล้ว")
            else->r.optString("state")
        };permission=r.optString("scope").takeUnless{it=="null"}.orEmpty()
        ready=false
        if(r.optString("state")!="AUTHORIZED")return
        val state=command("getStatus",expected=-1)
        ready=state.optBoolean("ok")&&state.optJSONObject("result")?.optBoolean("ready")==true
        if(!ready){status=t("Open WutFlow WP Live Lab on host first","เปิด WutFlow → WP → Live Lab บนโฮสต์หนึ่งครั้ง");return}
        val list=command("getSchema",expected=-1).optJSONObject("result")?.optJSONArray("parameters")
        schema=if(list==null)emptyList()else List(list.length()){list.getJSONObject(it)}
        if(schema.none{it.optString("id")==selected})selected=schema.firstOrNull{it.optBoolean("editable")}?.optString("id").orEmpty()
        command("getProfile",expected=-1).optJSONObject("result")?.let(::profile)
    }
    suspend fun preview(){
        val r=command("preview")
        if(r.optBoolean("ok")){previewData=r.optJSONObject("result");result="Frame "+r.optString("frameId")+" · "+(previewData?.optString("powerPct")?:"")+"%"}
    }
    fun run(block:suspend ()->Unit){
        if(busy)return
        busy=true
        scope.launch {
            try{block()}catch(e:kotlinx.coroutines.CancellationException){throw e}
            catch(_:Exception){status=t("Command unavailable","ส่งคำสั่งไม่ได้ ตรวจการเชื่อมต่อและสิทธิ์")}
            finally{busy=false}
        }
    }
    LaunchedEffect(Unit){run{refresh()}}
    LaunchedEffect(status=="PENDING_OWNER"){while(status=="PENDING_OWNER"){delay(1800);if(!busy)run{refresh()}}}
    Dialog(onDismissRequest=close,properties=DialogProperties(usePlatformDefaultWidth=false)){
        Surface(Modifier.fillMaxSize()){
            Column(Modifier.fillMaxSize().padding(8.dp)){
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
                    Text("WP Live Physics Lab",Modifier.weight(1f),style=MaterialTheme.typography.titleLarge)
                    FilledTonalButton({expanded=!expanded}){Text(if(expanded)t("Controls larger","ขยายการตั้งค่า")else t("Full screen","เต็มจอ"))}
                    TextButton(close){Text(t("Close","ปิด"))}
                }
                Text(status,style=MaterialTheme.typography.bodyMedium)
                BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()){
                    val wide=maxWidth>680.dp&&expanded
                    val controls: @Composable ()->Unit={
                        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
                            Row(Modifier.horizontalScroll(rememberScrollState())){
                                Button(enabled=!busy,onClick={run{val r=requestNow(JSONObject().put("labAction","authorize"));status=r.optString("state");if(status=="PENDING_OWNER")status="PENDING_OWNER"}}){Text(t("Authorize","ขอสิทธิ์"))}
                                TextButton(enabled=!busy,onClick={run{refresh()}}){Text(t("Refresh","รีเฟรช"))}
                                TextButton(enabled=permission.isNotEmpty()&&!busy,onClick={run{command("stop",expected=-1);permission="";ready=false}}){Text(t("Stop","หยุดควบคุม"))}
                            }
                            OutlinedTextField(filter,{filter=it},label={Text(t("Find parameter","ค้นหาค่า"))},singleLine=true,modifier=Modifier.fillMaxWidth())
                            Column(Modifier.heightIn(max=188.dp).verticalScroll(rememberScrollState())){
                                schema.filter{it.optString("id").contains(filter,ignoreCase=true)||it.optString("group").contains(filter,ignoreCase=true)}.forEach{p->
                                    val id=p.optString("id")
                                    TextButton({selected=id;draft=values.opt(id)?.toString().orEmpty()},Modifier.fillMaxWidth()){
                                        Text(id+" = "+values.opt(id)+" "+p.optString("unit")+(if(p.optBoolean("editable"))""else " · RO"))
                                    }
                                }
                            }
                            Text(selected+" · "+(selectedRow?.optString("min")?:"")+"…"+(selectedRow?.optString("max")?:""))
                            OutlinedTextField(draft,{draft=it},singleLine=true,label={Text(t("Value","ค่าทดลอง"))},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth(),enabled=editable&&selectedRow?.optBoolean("editable")==true)
                            Row(Modifier.horizontalScroll(rememberScrollState())){
                                Button(enabled=editable&&selectedRow?.optBoolean("editable")==true,onClick={run{
                                    val v=draft.toDoubleOrNull()?.takeIf{it.isFinite()}?:return@run
                                    val r=command("setParameters",JSONObject().put("parameters",JSONObject().put(selected,v)))
                                    if(r.optBoolean("ok")){r.optJSONObject("result")?.let(::profile);preview()}
                                }}){Text(t("Apply","ใช้ค่า"))}
                                TextButton(enabled=editable,onClick={run{val r=command("resetExperiment");if(r.optBoolean("ok")){r.optJSONObject("result")?.let(::profile);preview()}}}){Text(t("Reset","คืนเดิม"))}
                                TextButton(enabled=editable,onClick={run{command("saveExperiment")}}){Text(t("Save","บันทึก"))}
                            }
                            Row(Modifier.horizontalScroll(rememberScrollState())){
                                TextButton(enabled=editable,onClick={run{command("freezeSnapshot",JSONObject().put("frozen",true));preview()}}){Text(t("Freeze","พักภาพ"))}
                                TextButton(enabled=editable,onClick={run{command("freezeSnapshot",JSONObject().put("frozen",false));preview()}}){Text(t("Live","ภาพสด"))}
                                TextButton(enabled=editable,onClick={run{preview()}}){Text(t("Preview","ทำนาย"))}
                            }
                            TextButton(enabled=ready&&!busy,onClick={run{
                                val r=command("getComparison",expected=-1).optJSONObject("result")?.optJSONArray("shots")
                                shots=if(r==null)emptyList()else List(r.length()){r.getJSONObject(it).optString("shot_id")}.filter{it.isNotBlank()}
                            }}){Text(t("Recorded shots","รายชื่อช็อต"))}
                            Column(Modifier.heightIn(max=100.dp).verticalScroll(rememberScrollState())){shots.forEach{id->TextButton({shot=id}){Text(id.take(16))}}}
                            Text(shot.take(24))
                            Row{
                                TextButton(enabled=editable&&shot.isNotBlank(),onClick={run{
                                    val r=command("replayShot",JSONObject().put("shotId",shot));result=r.toString(1).take(12000)
                                }}){Text(t("Replay","ทวนช็อต"))}
                                TextButton(enabled=ready&&!busy&&shot.isNotBlank(),onClick={run{
                                    val r=command("getComparison",JSONObject().put("shotId",shot),-1)
                                    result=r.optJSONObject("result")?.let{p->JSONObject().put("status",p.optString("status")).put("a",p.optJSONObject("a")?.optJSONObject("metrics")).put("b",p.optJSONObject("b")?.optJSONObject("metrics")).toString(1)}?:r.optString("status")
                                }}){Text(t("Compare","ผลทวน"))}
                            }
                            previewData?.let{data->
                                Canvas(Modifier.fillMaxWidth().height(140.dp)){
                                    drawRect(Color(0xFF164F38))
                                    for(key in listOf("original","experimental")){
                                        val lines=data.optJSONObject(key)?.optJSONArray("lines")?:continue
                                        val color=if(key=="original")Color(0xFF73B9FF)else Color(0xFFFFB45B)
                                        for(i in 0 until lines.length()){
                                            val points=lines.optJSONObject(i)?.optJSONArray("points")?:continue
                                            var previous:Offset?=null
                                            for(j in 0 until points.length()){
                                                val point=points.optJSONArray(j)?:continue
                                                val x=point.optDouble(0);val y=point.optDouble(1)
                                                if(!x.isFinite()||!y.isFinite())continue
                                                val next=Offset((x/2*size.width).toFloat(),(y*size.height).toFloat())
                                                previous?.let{drawLine(color,it,next,2.dp.toPx(),pathEffect=if(key=="original")PathEffect.dashPathEffect(floatArrayOf(8f,6f))else null)}
                                                previous=next
                                            }
                                        }
                                    }
                                }
                                Text(t("Blue: baseline · Orange: experiment","ฟ้า: ค่าเดิม · ส้ม: ค่าทดลอง"))
                            }
                            Text(result,style=MaterialTheme.typography.bodySmall)
                        }
                    }
                    val image: @Composable ()->Unit={
                        if(picture!=null)Image(picture.asImageBitmap(),contentDescription=t("Shared game","ภาพเกมที่แชร์"),modifier=Modifier.fillMaxSize())
                        else Text(t("Waiting for authorized game image","รอภาพเกมที่ได้รับอนุญาต"))
                    }
                    if(wide)Row(Modifier.fillMaxSize(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                        Box(Modifier.weight(2f).fillMaxHeight()){image()}
                        Box(Modifier.weight(1f).fillMaxHeight()){controls()}
                    }else Column(Modifier.fillMaxSize()){
                        Box(Modifier.weight(if(expanded)1f else .55f).fillMaxWidth()){image()}
                        Box(Modifier.weight(1f).fillMaxWidth()){controls()}
                    }
                }
            }
        }
    }
}
