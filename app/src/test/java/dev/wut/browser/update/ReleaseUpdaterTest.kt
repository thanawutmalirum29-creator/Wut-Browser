package dev.wut.browser.update

import org.junit.Assert.*
import org.junit.Test

class ReleaseUpdaterTest {
    @Test fun comparesNumericSemanticVersionsWithoutLexicalOrderingBugs() {
        assertTrue(ReleaseUpdater.compareVersions("v0.10.0", "0.9.9") > 0)
        assertTrue(ReleaseUpdater.compareVersions("1.0.0", "0.99.99") > 0)
        assertEquals(0, ReleaseUpdater.compareVersions("v0.1.0", "0.1.0"))
        assertTrue(ReleaseUpdater.compareVersions("0.1.0", "0.2.0") < 0)
    }

    @Test fun sortsStableAfterItsPrereleasesAndNumericPrereleaseComponentsCorrectly() {
        assertTrue(ReleaseUpdater.compareVersions("0.2.0", "0.2.0-rc.9") > 0)
        assertTrue(ReleaseUpdater.compareVersions("0.2.0-rc.10", "0.2.0-rc.9") > 0)
        assertTrue(ReleaseUpdater.compareVersions("0.2.0-alpha", "0.2.0-beta") < 0)
        assertTrue(ReleaseUpdater.compareVersions("0.2.0-1", "0.2.0-alpha") < 0)
        assertTrue(ReleaseUpdater.compareVersions("0.2.0-alpha.1", "0.2.0-alpha") > 0)
    }

    @Test fun acceptsOnlyHttpsAssetsFromExactRepository() {
        val valid = "https://github.com/thanawutmalirum29-creator/Wut-Browser/releases/download/v0.2.0/wut-browser.apk"
        assertTrue(ReleaseUpdater.isRepositoryAssetUrl(valid))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("https://", "http://")))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("github.com", "github.com.attacker.invalid")))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("github.com", "github.com@attacker.invalid")))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("github.com/", "github.com:444/")))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("Wut-Browser", "Other-Browser")))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl("file:///sdcard/update.apk"))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl("javascript:alert(1)"))
        assertFalse(ReleaseUpdater.isRepositoryAssetUrl(valid.replace("/v0.2.0/", "/../")))
    }
}
