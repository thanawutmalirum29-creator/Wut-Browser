package dev.wut.browser.engine

import android.net.Uri
import android.view.View
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient

/** UI boundary. Runtime permissions and external apps always require a user decision. */
interface BrowserHost {
    fun onMessage(message: String) {}
    fun onFileChooser(tabId: String, callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean = false
    fun onPermissionRequest(tabId: String, request: PermissionRequest) { request.deny() }
    fun onPermissionRequestCanceled(tabId: String, request: PermissionRequest) {}
    fun onGeolocationPrompt(tabId: String, origin: String, callback: GeolocationPermissions.Callback) {
        callback.invoke(origin, false, false)
    }
    fun onExternalNavigation(url: String) {}
    fun onShowCustomView(view: View, callback: WebChromeClient.CustomViewCallback) { callback.onCustomViewHidden() }
    fun onHideCustomView() {}
}
