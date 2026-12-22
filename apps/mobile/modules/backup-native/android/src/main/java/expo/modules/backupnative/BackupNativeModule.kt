package expo.modules.backupnative

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * What a backup needs of the phone itself (docs/backups.md): scrypt's mixing, which takes JavaScript
 * seconds, and a written file forced onto the card. `src/BackupNativeModule.ts` is its JavaScript
 * face. Off the queue every module shares, since either can take a second. Nothing here keeps or
 * logs what it is given.
 */
class BackupNativeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BackupNative")

    AsyncFunction("mix") Coroutine { block: ByteArray, n: Int, r: Int ->
      withContext(Dispatchers.Default) {
        try {
          Scrypt.mix(block, n, r)
        } catch (e: OutOfMemoryError) {
          // A phone with too little left for it: the caller mixes in JavaScript, whose memory is its own.
          throw IllegalStateException("scrypt: no memory", e)
        }
      }
    }

    AsyncFunction("force") Coroutine { uri: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      withContext(Dispatchers.IO) { Force.file(context, uri) }
    }
  }
}
