package expo.modules.disguiselauncher

import android.content.pm.PackageManager
import org.junit.Assert.assertEquals
import org.junit.Test

class LauncherEntriesTest {
  private val asIs = PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
  private val on = PackageManager.COMPONENT_ENABLED_STATE_ENABLED
  private val off = PackageManager.COMPONENT_ENABLED_STATE_DISABLED

  /** Every entry as the manifest leaves it, with the given ones set. */
  private fun entries(vararg set: Pair<String, Int>): Map<String, Int> =
    mapOf(MAIN to asIs, OWN_ICON to asIs, "MainActivityCalculator1" to asIs, "MainActivityNotes3" to asIs) + set

  @Test
  fun aPhoneDisguisedUnderVersion8LosesLangQuestsIconAndGetsItsLinksBack() {
    // Version 8 put the disguise on by turning .MainActivity off and the calculator on.
    val states = entries(MAIN to off, "MainActivityCalculator1" to on)
    assertEquals(listOf(OWN_ICON to off, MAIN to on), repairs(states))
  }

  @Test
  fun aPhoneThatTookItsDisguiseOffUnderVersion8NeedsNothing() {
    // Version 8 took it off by turning .MainActivity back on and the calculator off.
    assertEquals(emptyList<Pair<String, Int>>(), repairs(entries(MAIN to on, "MainActivityCalculator1" to off)))
  }

  @Test
  fun aPhoneThatNeverWoreOneNeedsNothing() {
    assertEquals(emptyList<Pair<String, Int>>(), repairs(entries()))
  }

  @Test
  fun aDisguiseWornUnderVersion9OrLaterNeedsNothing() {
    // From version 9 a disguise turns LangQuest's own icon off and leaves .MainActivity on.
    assertEquals(emptyList<Pair<String, Int>>(), repairs(entries(OWN_ICON to off, "MainActivityNotes3" to on)))
  }

  @Test
  fun mainActivityOffWithNoDisguiseOnComesBackOnAndLeavesLangQuestsIcon() {
    assertEquals(listOf(MAIN to on), repairs(entries(MAIN to off)))
  }

  @Test
  fun anEntryIsNamedByItsClasssSimpleName() {
    assertEquals("MainActivityCalculator1", simpleName("com.frontierrnd.langquestnext.MainActivityCalculator1"))
    assertEquals(MAIN, simpleName("com.frontierrnd.langquestnext.MainActivity"))
  }
}
