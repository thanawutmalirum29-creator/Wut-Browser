package dev.wut.browser.host

import org.junit.Assert.*
import org.junit.Test

class AppVideoBufferTest {
    private fun config()=byteArrayOf(0,0,0,1,0x67,0x42,0,0x1e,0,0,0,1,0x68,1)
    private fun slice(key:Boolean, size:Int=12)=ByteArray(size).apply {this[0]=0;this[1]=0;this[2]=0;this[3]=1;this[4]=(if(key)0x65 else 0x41).toByte()}
    @Test fun attachesRealConfigAndNeverReplaysDeltaWithoutKey() {
        val q=AppVideoBuffer(100,64)
        assertTrue(q.configuration(config()))
        assertEquals("avc1.42001E",q.codec)
        q.append(slice(false),1,false)
        assertTrue(q.read(0).needKey)
        q.append(slice(true),2,true)
        q.append(slice(false),3,false)
        val b=q.read(0)
        assertTrue(b.reset);assertTrue(b.units.first().key)
        assertArrayEquals(config(),b.units.first().bytes.copyOf(config().size))
        assertFalse(q.read(b.units.last().sequence).reset)
        assertTrue(q.read(b.units.last().sequence).units.isEmpty())
    }
    @Test fun slowViewerResyncsAndOldConfigIsCleared() {
        val q=AppVideoBuffer(80,64)
        assertTrue(q.configuration(config()))
        q.append(slice(true),1,true)
        val old=q.read(0).units.first().sequence
        repeat(9){q.append(slice(false),2L+it,false)}
        assertTrue(q.read(old).needKey)
        q.append(slice(true),20,true)
        assertTrue(q.read(old).reset)
        assertTrue(q.read(old).units.first().key)
        q.clear()
        assertNull(q.codec)
        assertTrue(q.read(old).needKey)
    }
    @Test fun joiningUsesLatestIndependentFrameAndNewConfigAfterResize() {
        val q=AppVideoBuffer(500,128)
        assertTrue(q.configuration(config()))
        q.append(slice(true),1,true)
        q.append(slice(false),2,false)
        q.append(slice(true),3,true)
        q.append(slice(false),4,false)
        val b=q.read(0)
        assertTrue(b.reset)
        assertEquals(3L,b.units.first().ptsUs)
        assertTrue(b.units.first().key)
        val old=b.units.last().sequence
        q.clear()
        assertTrue(q.configuration(config()))
        q.append(slice(false),5,false)
        assertTrue(q.read(old).needKey)
        q.append(slice(true),6,true)
        assertTrue(q.read(old).units.first().key)
    }
}
