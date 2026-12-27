"""An ordinary ZIP, supporting readers that have no API implementation."""
import io
import json
from pathlib import Path
import sys
import zipfile

base = Path(sys.argv[1])
index = json.load(sys.stdin)
out = io.BytesIO()


def data(ref):
    return (base / 'objects' / (ref['sha256'] + '.json')).read_bytes()


with zipfile.ZipFile(out, 'w') as archive:
    def put(name, content, compression=zipfile.ZIP_DEFLATED):
        archive.writestr(zipfile.ZipInfo(name), content,
                         compress_type=compression, compresslevel=9)

    put('credits.json', json.dumps(index['credit'], indent=2))
    put('books.json', json.dumps(index['books']))
    for group, ref in index['groups'].items():
        if not group.replace('-', '').isalnum():
            raise ValueError('Invalid group')
        items = json.loads(data(ref))['items']
        for item in items:
            item['script'] = json.loads(data(item.pop('transcript')))
        put('transcripts/' + group + '.json',
            json.dumps(items, ensure_ascii=False, separators=(',', ':')))
    covers = []
    for ref in index['images'].values():
        for item in json.loads(data(ref))['items']:
            cover = next(v for v in item.pop('views') if v['number'] == item['cover'])
            name = cover['preview']['sha256'] + '.webp'
            item['preview'] = 'pictures/' + name
            covers.append(item)
            if item['preview'] not in archive.NameToInfo:
                put(item['preview'], (base / 'objects' / name).read_bytes(),
                    zipfile.ZIP_STORED)
    put('subjects.json', json.dumps(covers, ensure_ascii=False, separators=(',', ':')))
sys.stdout.buffer.write(out.getvalue())
