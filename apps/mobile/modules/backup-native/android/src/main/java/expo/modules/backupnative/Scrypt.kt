package expo.modules.backupnative

/**
 * scrypt's mixing (RFC 7914's scryptROMix, on Salsa20/8) for a backup's password (docs/backups.md): the
 * part that takes the time and the memory, 128 * r * n bytes. The rest of scrypt, PBKDF2 once before and
 * once after, is JavaScript's (apps/mobile/src/backup/scryptModel.ts), which also holds this mixing
 * written out for a build without the module. test-vectors.json holds the two, and the
 * Swift's, to the same answers. Pure.
 */
object Scrypt {
  /** One block of 128 * r bytes, mixed. [n] is a power of two. */
  fun mix(block: ByteArray, n: Int, r: Int): ByteArray {
    require(r in 1..64 && n >= 2 && n and (n - 1) == 0 && block.size == 128 * r) { "scrypt: cost" }
    val words = 32 * r
    require(words.toLong() * n <= Int.MAX_VALUE) { "scrypt: cost" }
    val v = IntArray(words * n)
    var x = IntArray(words) { i -> read(block, 4 * i) }
    var y = IntArray(words)
    for (i in 0 until n) {
      System.arraycopy(x, 0, v, i * words, words)
      blockMix(x, y, r)
      val swap = x; x = y; y = swap
    }
    for (i in 0 until n) {
      val at = (x[words - 16] and (n - 1)) * words
      for (k in 0 until words) x[k] = x[k] xor v[at + k]
      blockMix(x, y, r)
      val swap = x; x = y; y = swap
    }
    val out = ByteArray(block.size)
    for (i in 0 until words) write(out, 4 * i, x[i])
    v.fill(0); x.fill(0); y.fill(0)
    return out
  }

  private fun read(b: ByteArray, at: Int): Int =
    (b[at].toInt() and 255) or ((b[at + 1].toInt() and 255) shl 8) or ((b[at + 2].toInt() and 255) shl 16) or (b[at + 3].toInt() shl 24)

  private fun write(b: ByteArray, at: Int, w: Int) {
    b[at] = w.toByte(); b[at + 1] = (w ushr 8).toByte(); b[at + 2] = (w ushr 16).toByte(); b[at + 3] = (w ushr 24).toByte()
  }

  /** scryptBlockMix: [from]'s 2r blocks of 16 words mixed into [to], the even ones first. */
  private fun blockMix(from: IntArray, to: IntArray, r: Int) {
    val tail = 32 * r - 16
    var a0 = from[tail + 0]; var a1 = from[tail + 1]; var a2 = from[tail + 2]; var a3 = from[tail + 3]
    var a4 = from[tail + 4]; var a5 = from[tail + 5]; var a6 = from[tail + 6]; var a7 = from[tail + 7]
    var a8 = from[tail + 8]; var a9 = from[tail + 9]; var a10 = from[tail + 10]; var a11 = from[tail + 11]
    var a12 = from[tail + 12]; var a13 = from[tail + 13]; var a14 = from[tail + 14]; var a15 = from[tail + 15]
    for (b in 0 until 2 * r) {
      val i = 16 * b
      a0 = a0 xor from[i + 0]; a1 = a1 xor from[i + 1]; a2 = a2 xor from[i + 2]; a3 = a3 xor from[i + 3]
      a4 = a4 xor from[i + 4]; a5 = a5 xor from[i + 5]; a6 = a6 xor from[i + 6]; a7 = a7 xor from[i + 7]
      a8 = a8 xor from[i + 8]; a9 = a9 xor from[i + 9]; a10 = a10 xor from[i + 10]; a11 = a11 xor from[i + 11]
      a12 = a12 xor from[i + 12]; a13 = a13 xor from[i + 13]; a14 = a14 xor from[i + 14]; a15 = a15 xor from[i + 15]
      var x0 = a0; var x1 = a1; var x2 = a2; var x3 = a3; var x4 = a4; var x5 = a5; var x6 = a6; var x7 = a7
      var x8 = a8; var x9 = a9; var x10 = a10; var x11 = a11; var x12 = a12; var x13 = a13; var x14 = a14; var x15 = a15
      var u: Int
      for (round in 0 until 4) {
        u = x0 + x12; x4 = x4 xor ((u shl 7) or (u ushr 25)); u = x4 + x0; x8 = x8 xor ((u shl 9) or (u ushr 23))
        u = x8 + x4; x12 = x12 xor ((u shl 13) or (u ushr 19)); u = x12 + x8; x0 = x0 xor ((u shl 18) or (u ushr 14))
        u = x5 + x1; x9 = x9 xor ((u shl 7) or (u ushr 25)); u = x9 + x5; x13 = x13 xor ((u shl 9) or (u ushr 23))
        u = x13 + x9; x1 = x1 xor ((u shl 13) or (u ushr 19)); u = x1 + x13; x5 = x5 xor ((u shl 18) or (u ushr 14))
        u = x10 + x6; x14 = x14 xor ((u shl 7) or (u ushr 25)); u = x14 + x10; x2 = x2 xor ((u shl 9) or (u ushr 23))
        u = x2 + x14; x6 = x6 xor ((u shl 13) or (u ushr 19)); u = x6 + x2; x10 = x10 xor ((u shl 18) or (u ushr 14))
        u = x15 + x11; x3 = x3 xor ((u shl 7) or (u ushr 25)); u = x3 + x15; x7 = x7 xor ((u shl 9) or (u ushr 23))
        u = x7 + x3; x11 = x11 xor ((u shl 13) or (u ushr 19)); u = x11 + x7; x15 = x15 xor ((u shl 18) or (u ushr 14))
        u = x0 + x3; x1 = x1 xor ((u shl 7) or (u ushr 25)); u = x1 + x0; x2 = x2 xor ((u shl 9) or (u ushr 23))
        u = x2 + x1; x3 = x3 xor ((u shl 13) or (u ushr 19)); u = x3 + x2; x0 = x0 xor ((u shl 18) or (u ushr 14))
        u = x5 + x4; x6 = x6 xor ((u shl 7) or (u ushr 25)); u = x6 + x5; x7 = x7 xor ((u shl 9) or (u ushr 23))
        u = x7 + x6; x4 = x4 xor ((u shl 13) or (u ushr 19)); u = x4 + x7; x5 = x5 xor ((u shl 18) or (u ushr 14))
        u = x10 + x9; x11 = x11 xor ((u shl 7) or (u ushr 25)); u = x11 + x10; x8 = x8 xor ((u shl 9) or (u ushr 23))
        u = x8 + x11; x9 = x9 xor ((u shl 13) or (u ushr 19)); u = x9 + x8; x10 = x10 xor ((u shl 18) or (u ushr 14))
        u = x15 + x14; x12 = x12 xor ((u shl 7) or (u ushr 25)); u = x12 + x15; x13 = x13 xor ((u shl 9) or (u ushr 23))
        u = x13 + x12; x14 = x14 xor ((u shl 13) or (u ushr 19)); u = x14 + x13; x15 = x15 xor ((u shl 18) or (u ushr 14))
      }
      a0 += x0; a1 += x1; a2 += x2; a3 += x3; a4 += x4; a5 += x5; a6 += x6; a7 += x7
      a8 += x8; a9 += x9; a10 += x10; a11 += x11; a12 += x12; a13 += x13; a14 += x14; a15 += x15
      val at = (if (b and 1 == 1) 16 * r else 0) + 16 * (b shr 1)
      to[at + 0] = a0; to[at + 1] = a1; to[at + 2] = a2; to[at + 3] = a3
      to[at + 4] = a4; to[at + 5] = a5; to[at + 6] = a6; to[at + 7] = a7
      to[at + 8] = a8; to[at + 9] = a9; to[at + 10] = a10; to[at + 11] = a11
      to[at + 12] = a12; to[at + 13] = a13; to[at + 14] = a14; to[at + 15] = a15
    }
  }
}
