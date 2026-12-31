package expo.modules.backupnative

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.IOException

/**
 * A written file forced onto the card or stick it is on. A file that is closed may still be only in the
 * phone's memory for up to half a minute: a card pulled out right after "Saved" would lack it.
 */
object Force {
  /** Android's own app for cards, sticks and the phone's memory: only its files are on a storage to force them to. */
  private const val STORAGE = "com.android.externalstorage.documents"

  /**
   * True once the storage says the file is on it; false where nothing can say (a folder of Drive's or
   * another app's, which is not opened a second time). Throws when the storage failed or is gone, since
   * the file is then not there. Opened to read: forcing needs no more, and nothing is taken for changed.
   */
  fun file(context: Context, uri: String): Boolean {
    val at = Uri.parse(uri)
    if (at.scheme == "content" && at.authority != STORAGE) return false
    val open = try {
      if (at.scheme == "content") context.contentResolver.openFileDescriptor(at, "r")
      else ParcelFileDescriptor.open(File(at.path ?: return false), ParcelFileDescriptor.MODE_READ_ONLY)
    } catch (e: IOException) {
      // Written and closed a moment ago, and not there now: the card is out.
      throw IOException("fsync: the file is gone", e)
    } catch (_: RuntimeException) {
      null
    } ?: return false
    return open.use {
      try {
        Os.fsync(it.fileDescriptor)
        true
      } catch (e: ErrnoException) {
        if (failed(e.errno)) throw IOException("fsync: ${OsConstants.errnoName(e.errno)}", e)
        false
      }
    }
  }

  /** The storage itself failed, is full or went away; anything else is a file that cannot be forced. */
  private fun failed(errno: Int) = errno == OsConstants.EIO || errno == OsConstants.ENOSPC || errno == OsConstants.ENXIO || errno == OsConstants.ENODEV
}
