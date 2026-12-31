import Foundation

/**
 * scrypt's mixing (RFC 7914's scryptROMix, on Salsa20/8) for a backup's password (docs/backups.md): the
 * part that takes the time and the memory, 128 * r * n bytes. The rest of scrypt, PBKDF2 once before and
 * once after, is JavaScript's (apps/mobile/src/backup/scryptModel.ts), which also holds this mixing
 * written out for a build without the module. test-vectors.json holds the two, and the
 * Kotlin's, to the same answers. Pure.
 */
enum Scrypt {
  struct Cost: Error {}

  /** One block of 128 * r bytes, mixed. `n` is a power of two. */
  static func mix(_ block: Data, n: Int, r: Int) throws -> Data {
    guard (1...64).contains(r), n >= 2, n <= 1 << 24, n & (n - 1) == 0, block.count == 128 * r else { throw Cost() }
    let words = 32 * r
    let v = UnsafeMutablePointer<UInt32>.allocate(capacity: words * n)
    var x = UnsafeMutablePointer<UInt32>.allocate(capacity: words)
    var y = UnsafeMutablePointer<UInt32>.allocate(capacity: words)
    defer {
      // Said to the compiler as something that must happen: a plain fill right before a free may be left out.
      for (p, count) in [(v, words * n), (x, words), (y, words)] {
        memset_s(p, count * 4, 0, count * 4)
        p.deallocate()
      }
    }
    let bytes = [UInt8](block)
    for i in 0..<words {
      x[i] = UInt32(bytes[4 * i]) | UInt32(bytes[4 * i + 1]) << 8 | UInt32(bytes[4 * i + 2]) << 16 | UInt32(bytes[4 * i + 3]) << 24
    }
    for i in 0..<n {
      (v + i * words).update(from: x, count: words)
      blockMix(x, y, r)
      swap(&x, &y)
    }
    let mask = UInt32(n - 1)
    for _ in 0..<n {
      let from = v + Int(x[words - 16] & mask) * words
      for k in 0..<words { x[k] ^= from[k] }
      blockMix(x, y, r)
      swap(&x, &y)
    }
    var out = Data(capacity: block.count)
    for i in 0..<words {
      let w = x[i]
      out.append(contentsOf: [UInt8(truncatingIfNeeded: w), UInt8(truncatingIfNeeded: w >> 8), UInt8(truncatingIfNeeded: w >> 16), UInt8(truncatingIfNeeded: w >> 24)])
    }
    return out
  }

  /** scryptBlockMix: `from`'s 2r blocks of 16 words mixed into `to`, the even ones first. */
  private static func blockMix(_ from: UnsafeMutablePointer<UInt32>, _ to: UnsafeMutablePointer<UInt32>, _ r: Int) {
    let tail = from + (32 * r - 16)
    var a0 = tail[0], a1 = tail[1], a2 = tail[2], a3 = tail[3]
    var a4 = tail[4], a5 = tail[5], a6 = tail[6], a7 = tail[7]
    var a8 = tail[8], a9 = tail[9], a10 = tail[10], a11 = tail[11]
    var a12 = tail[12], a13 = tail[13], a14 = tail[14], a15 = tail[15]
    for b in 0..<(2 * r) {
      let f = from + 16 * b
      a0 ^= f[0]; a1 ^= f[1]; a2 ^= f[2]; a3 ^= f[3]; a4 ^= f[4]; a5 ^= f[5]; a6 ^= f[6]; a7 ^= f[7]
      a8 ^= f[8]; a9 ^= f[9]; a10 ^= f[10]; a11 ^= f[11]; a12 ^= f[12]; a13 ^= f[13]; a14 ^= f[14]; a15 ^= f[15]
      var x0 = a0, x1 = a1, x2 = a2, x3 = a3, x4 = a4, x5 = a5, x6 = a6, x7 = a7
      var x8 = a8, x9 = a9, x10 = a10, x11 = a11, x12 = a12, x13 = a13, x14 = a14, x15 = a15
      var u: UInt32
      for _ in 0..<4 {
        u = x0 &+ x12; x4 ^= (u << 7) | (u >> 25); u = x4 &+ x0; x8 ^= (u << 9) | (u >> 23)
        u = x8 &+ x4; x12 ^= (u << 13) | (u >> 19); u = x12 &+ x8; x0 ^= (u << 18) | (u >> 14)
        u = x5 &+ x1; x9 ^= (u << 7) | (u >> 25); u = x9 &+ x5; x13 ^= (u << 9) | (u >> 23)
        u = x13 &+ x9; x1 ^= (u << 13) | (u >> 19); u = x1 &+ x13; x5 ^= (u << 18) | (u >> 14)
        u = x10 &+ x6; x14 ^= (u << 7) | (u >> 25); u = x14 &+ x10; x2 ^= (u << 9) | (u >> 23)
        u = x2 &+ x14; x6 ^= (u << 13) | (u >> 19); u = x6 &+ x2; x10 ^= (u << 18) | (u >> 14)
        u = x15 &+ x11; x3 ^= (u << 7) | (u >> 25); u = x3 &+ x15; x7 ^= (u << 9) | (u >> 23)
        u = x7 &+ x3; x11 ^= (u << 13) | (u >> 19); u = x11 &+ x7; x15 ^= (u << 18) | (u >> 14)
        u = x0 &+ x3; x1 ^= (u << 7) | (u >> 25); u = x1 &+ x0; x2 ^= (u << 9) | (u >> 23)
        u = x2 &+ x1; x3 ^= (u << 13) | (u >> 19); u = x3 &+ x2; x0 ^= (u << 18) | (u >> 14)
        u = x5 &+ x4; x6 ^= (u << 7) | (u >> 25); u = x6 &+ x5; x7 ^= (u << 9) | (u >> 23)
        u = x7 &+ x6; x4 ^= (u << 13) | (u >> 19); u = x4 &+ x7; x5 ^= (u << 18) | (u >> 14)
        u = x10 &+ x9; x11 ^= (u << 7) | (u >> 25); u = x11 &+ x10; x8 ^= (u << 9) | (u >> 23)
        u = x8 &+ x11; x9 ^= (u << 13) | (u >> 19); u = x9 &+ x8; x10 ^= (u << 18) | (u >> 14)
        u = x15 &+ x14; x12 ^= (u << 7) | (u >> 25); u = x12 &+ x15; x13 ^= (u << 9) | (u >> 23)
        u = x13 &+ x12; x14 ^= (u << 13) | (u >> 19); u = x14 &+ x13; x15 ^= (u << 18) | (u >> 14)
      }
      a0 = a0 &+ x0; a1 = a1 &+ x1; a2 = a2 &+ x2; a3 = a3 &+ x3
      a4 = a4 &+ x4; a5 = a5 &+ x5; a6 = a6 &+ x6; a7 = a7 &+ x7
      a8 = a8 &+ x8; a9 = a9 &+ x9; a10 = a10 &+ x10; a11 = a11 &+ x11
      a12 = a12 &+ x12; a13 = a13 &+ x13; a14 = a14 &+ x14; a15 = a15 &+ x15
      let t = to + (b & 1 == 1 ? 16 * r : 0) + 16 * (b >> 1)
      t[0] = a0; t[1] = a1; t[2] = a2; t[3] = a3; t[4] = a4; t[5] = a5; t[6] = a6; t[7] = a7
      t[8] = a8; t[9] = a9; t[10] = a10; t[11] = a11; t[12] = a12; t[13] = a13; t[14] = a14; t[15] = a15
    }
  }
}
