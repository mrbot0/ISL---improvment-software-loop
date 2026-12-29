import zlib from 'node:zlib';

/**
 * A zip file, for the few things that have to be one. No dates: the same files always make the same bytes.
 * @param {{name: string, data: Buffer|string}[]} files  names with `/`, at most 65535 of them, 4 GB in all
 */
export function zip(files) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const { name, data } of files) {
    const raw = Buffer.from(data);
    const packed = zlib.deflateRawSync(raw);
    const called = Buffer.from(name);
    const about = Buffer.alloc(26); // the same for the file and for the index
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(0x0800, 2); // the names are UTF-8
    about.writeUInt16LE(8, 4);
    about.writeUInt16LE(0x21, 8); // 1 January 1980: the first day there is
    about.writeUInt32LE(zlib.crc32(raw), 10);
    about.writeUInt32LE(packed.length, 14);
    about.writeUInt32LE(raw.length, 18);
    about.writeUInt16LE(called.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), about, called, packed);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, rest, called);
    at += 30 + called.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
