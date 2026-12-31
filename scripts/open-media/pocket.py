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
    if 'books' in index:
        put('books.json', json.dumps(index['books']))
    if 'language' in index:
        put('language.json', json.dumps(index['language']))
        for group, ref in index['labels'].items():
            if not group.isalnum():
                raise ValueError('Invalid category')
            put('labels/' + group + '.json', data(ref))
    for group, ref in index['groups'].items():
        if not group.replace('-', '').isalnum():
            raise ValueError('Invalid group')
        items = json.loads(data(ref))['items']
        for item in items:
            if 'transcript' in item:
                item['script'] = json.loads(data(item.pop('transcript')))
        put('transcripts/' + group + '.json',
            json.dumps(items, ensure_ascii=False, separators=(',', ':')))
    covers = []
    for ref in index.get('images', {}).values():
        for item in json.loads(data(ref))['items']:
            if 'books' not in index:
                item.pop('title', None)
            cover = next(v for v in item.pop('views') if v['number'] == item['cover'])
            name = cover['preview']['sha256'] + '.webp'
            item['preview'] = 'pictures/' + name
            covers.append(item)
            if item['preview'] not in archive.NameToInfo:
                put(item['preview'], (base / 'objects' / name).read_bytes(),
                    zipfile.ZIP_STORED)
    if 'images' in index:
        put('subjects.json', json.dumps(covers, ensure_ascii=False, separators=(',', ':')))
sys.stdout.buffer.write(out.getvalue())
