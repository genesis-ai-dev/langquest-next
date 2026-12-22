import ExpoModulesCore

/**
 * What a backup needs of the phone itself (docs/backups.md): scrypt's mixing, which takes JavaScript
 * seconds, and a written file forced onto the stick. `src/BackupNativeModule.ts` is its JavaScript
 * face. Off the queue every module shares, since either can take a second. Nothing here keeps or
 * logs what it is given.
 */
public class BackupNativeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackupNative")

    AsyncFunction("mix") { (block: Data, n: Int, r: Int) async throws -> Data in
      try await Task.detached(priority: .userInitiated) { try Scrypt.mix(block, n: n, r: r) }.value
    }

    AsyncFunction("force") { (uri: String) async throws -> Bool in
      try await Task.detached(priority: .userInitiated) { try Force.file(uri) }.value
    }
  }
}
