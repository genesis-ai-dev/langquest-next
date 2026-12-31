/**
 * The Backblaze half of scripts/second-copy-key.sh: reads the account's master key from stdin, makes the bucket and a
 * key that can add files to it and delete none, proves both, and writes the new key, and nothing else, to stdout.
 */
import { pathToFileURL } from 'node:url';
import { B2Error, b2Call, b2SignIn, b2Store, type B2Options, type B2Session } from '../server/b2';

/** Bucket names are shared by all of Backblaze. */
export const BUCKET = 'langquest-next-second-copy';
/** No deleteFiles, writeBuckets or bypassGovernance: whoever holds the Worker's key can add to the copy, never take from it. */
export const CAPABILITIES = ['listBuckets', 'listFiles', 'readFiles', 'writeFiles'];
const TEST_FILE = 'second-copy-test.txt';

export async function makeSecondCopyKey(master: string, say: (line: string) => void, o: B2Options = {}): Promise<string> {
  const account = await b2SignIn(master, o);
  for (const needed of ['writeBuckets', 'writeKeys', 'listBuckets', 'listFiles', 'deleteFiles']) {
    if (!account.capabilities.includes(needed)) throw new Error(`This key may not ${needed}: use the master application key (Application Keys, Generate New Master Application Key).`);
  }
  say(`✓ signed in to Backblaze; the account keeps its files in ${account.region}`);

  const { buckets } = await b2Call<{ buckets: { bucketId: string; bucketType: string }[] }>(account, 'b2_list_buckets', { accountId: account.accountId, bucketName: BUCKET }, o);
  if (buckets[0] && buckets[0].bucketType !== 'allPrivate') throw new Error(`The bucket ${BUCKET} is not private. Make it private on Backblaze first.`);
  const bucketId = buckets[0]?.bucketId
    ?? (await b2Call<{ bucketId: string }>(account, 'b2_create_bucket', { accountId: account.accountId, bucketName: BUCKET, bucketType: 'allPrivate' }, o)).bucketId;
  say(`✓ the private bucket ${BUCKET} ${buckets[0] ? 'is there already' : 'is made'}`);

  const made = await b2Call<{ applicationKeyId: string; applicationKey: string }>(account, 'b2_create_key',
    { accountId: account.accountId, keyName: BUCKET, capabilities: CAPABILITIES, bucketIds: [bucketId] }, o);
  const secret = `${made.applicationKeyId}:${made.applicationKey}`;
  await prove(await b2SignIn(secret, o), account, bucketId, o);
  say('✓ a new key can add files to that bucket and read them, and Backblaze refused its try to delete one');
  return secret;
}

/** The new key adds a file and reads it back, and may not delete it; then the master key removes the file. */
async function prove(limited: B2Session, account: B2Session, bucketId: string, o: B2Options): Promise<void> {
  const store = b2Store(limited, o);
  const bytes = new TextEncoder().encode('LangQuest second copy: a test file');
  await store.put(TEST_FILE, bytes, 'text/plain');
  if (!Buffer.from(await store.get(TEST_FILE)).equals(Buffer.from(bytes))) throw new Error('The test file came back different.');
  const { files } = await b2Call<{ files: { fileId: string; fileName: string }[] }>(account, 'b2_list_file_names', { bucketId, prefix: TEST_FILE, maxFileCount: 1 }, o);
  const file = files[0];
  if (!file) throw new Error('The test file is not in the bucket.');
  const refused = await b2Call(limited, 'b2_delete_file_version', { fileId: file.fileId, fileName: file.fileName }, o)
    .then(() => false, (e: unknown) => { if (e instanceof B2Error && e.status === 401) return true; throw e; });
  if (!refused) throw new Error('The new key could delete a file, so it is not used.');
  await b2Call(account, 'b2_delete_file_version', { fileId: file.fileId, fileName: file.fileName }, o);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  let master = '';
  for await (const chunk of process.stdin) master += chunk;
  try {
    process.stdout.write(await makeSecondCopyKey(master.replace(/\s+/g, ''), (line) => console.error(line)));
  } catch (e) {
    // B2's own code word, never the key.
    console.error(`x ${e instanceof B2Error && e.status === 401 ? 'Backblaze does not know this key. Copy the keyID and the applicationKey again.' : e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
