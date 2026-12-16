package dev.wut.browser.update

import android.content.Context
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import org.json.JSONObject

/** The signed data format has no URLs, file paths, scripts or native switches. */
internal data class StreamProfile(
    val revision: Int = 0,
    val rttMs: Int = 250,
    val lowFps: Int = 8,
    val loadPercent: Int = 90,
) {
    companion object {
        private const val PUBLIC_KEY = "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAijXzGQ5e+o6CUUX9XuSxcwId57+VcmTdQFW2pRciUaK0oR2/0ZWKHllh1LynG9qOnmI6qcBgFSjr4LKIRQUsPGww3Yy86a/kN/9d2Urf4TAXMDGtO2R468HUd7k1iMD04lSSpFJuP7sny3OfI6xqQ6LV/qc8GFmXTpK3K+DCLkx7/p/eAu+wJA+D1jzcfDr/r4zmBd4GQAQvVzu2ocbwBIQgMdlFS0OGgmioSWgA0JZQgE8tsE/JVluaPX1jLlXtmKH7UwARrueQ7VrAM4ywWgC3Iuz2n3XEOp+vZXQuVeiP558xhQONVw83BU3k8Hor2Oy3tSSTk2jyY0Hq72AaTcaBrFEhT1G9DHs6RwCHiq8MkSnoq2uU/gn+MoHoqo1BtWjyCk2o+nByF3s60ZLmE+I5117CfVPpsLvcoDsAC4J/hwjIdgRtUXsJ7i9kdRa3yT0+Nk4UAXzIick+xuA7/LdlsIqzc1rnb8ognWLOaPQw5/MQ9+2XFD1PhOhNfLOWsJDYIsEirxuWYsQdcmZdRYom0ABpF3Dlt7CBH62twMgtqzq7HD21fZjhS+KIaRXiLxIJUDsrTP+IVxIh0xt+9fSrNY+cuhd1GKW3ekpWrRFAXrbgteH0Za5UYrLZO2+F1Mcf5k3kRDabKw39pXogn6VJ7/V9V9jtAdg7syqUX6ECAwEAAQ=="

        internal fun verifiedPayload(text: String, key: String = PUBLIC_KEY): JSONObject {
            require(text.length <= 32768)
            val json = JSONObject(text)
            val decoder = Base64.getDecoder()
            val bytes = decoder.decode(json.getString("payload"))
            val verifier = Signature.getInstance("SHA256withRSA")
            verifier.initVerify(KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(decoder.decode(key))))
            verifier.update(bytes)
            val signature = decoder.decode(json.getString("signature"))
            // Providers may throw instead of returning false on a wrong-length signature.
            val trusted = try { verifier.verify(signature) } catch (_: java.security.SignatureException) { false }
            require(trusted) { "Invalid release signature" }
            return JSONObject(bytes.toString(Charsets.UTF_8))
        }

        internal fun verify(text: String, key: String = PUBLIC_KEY): StreamProfile {
            val profile = verifiedPayload(text, key)
            require(profile.getString("format") == "wut-delivery-v1")
            fun number(name: String, range: IntRange) = (profile.get(name) as Int).also { require(it in range) }
            return StreamProfile(number("revision", 1..Int.MAX_VALUE), number("rttMs", 100..1500),
                number("lowFps", 3..30), number("loadPercent", 60..100))
        }

        private fun read(context: Context, name: String) = runCatching {
            verify(requireNotNull(UpdateJobs.preferences(context).getString(name, null)))
        }.getOrNull()

        fun active(context: Context): StreamProfile =
            read(context, "current") ?: read(context, "previous") ?: StreamProfile()

        @Synchronized fun apply(context: Context, text: String): StreamProfile {
            val next = verify(text)
            val prefs = UpdateJobs.preferences(context)
            val high = prefs.getInt("highest", 0)
            require(next.revision >= high) { "Obsolete profile" }
            if (next.revision == high && read(context, "current") == next) return next
            val edit = prefs.edit()
            if (read(context, "current") != null) edit.putString("previous", prefs.getString("current", null))
            check(edit.putString("current", text).putInt("highest", next.revision).commit())
            return next
        }

        @Synchronized fun restore(context: Context): StreamProfile {
            val prefs = UpdateJobs.preferences(context)
            val prior = prefs.getString("previous", null)?.takeIf { read(context, "previous") != null }
            check(prefs.edit().putString("current", prior).remove("previous").commit())
            return active(context)
        }
    }
}
