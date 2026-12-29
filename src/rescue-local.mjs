import { constants, lstatSync, openSync, closeSync, readSync, fstatSync } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import * as zlib from 'node:zlib'
import { makeRescueReader, rescueLimits, rescueDocument } from './rescue.mjs'

function fill(fd, buffer, at) {
  let offset=0
  while (offset<buffer.length) {
    const size=readSync(fd,buffer,offset,buffer.length-offset,at+offset)
    if (!size) throw new Error('rescueChanged')
    offset+=size
  }
  return buffer
}

function* chunks(fd,start,end,size=512*1024) {
  for (let at=start;at<end;at+=size) yield fill(fd,Buffer.allocUnsafe(Math.min(size,end-at)),at)
}

// Several frames are common in a log. On some Node versions a single
// decoder stops at the first frame or returns a prefix on truncated input.
// Check the framing (RFC 8878 section 3.1) before decoding each frame. All
// actual decompression, including content checksums, is handled by Node.
function* zstdRanges(fd, length) {
  const scratch=Buffer.allocUnsafe(64*1024)
  let base=-1,available=0,at=0,blocks=0,frames=0
  function take(n) {
    if (at+n>length) throw new Error('rescueCompression')
    if (at<base || at+n>base+available) {
      base=at
      available=Math.min(length-at,scratch.length)
      fill(fd,scratch.subarray(0,available),at)
    }
    const p=at-base
    at+=n
    return scratch.subarray(p,p+n)
  }
  while (at<length) {
    if (++frames>65536) throw new Error('rescueLimit')
    const start=at,magic=take(4).readUInt32LE()
    if (magic>=0x184d2a50 && magic<=0x184d2a5f) {
      const bytes=take(4).readUInt32LE()
      at+=bytes
      if (at>length) throw new Error('rescueCompression')
      continue
    }
    if (magic!==0xfd2fb528) throw new Error('rescueCompression')
    const flag=take(1)[0]
    if (flag&8) throw new Error('rescueCompression')
    const single=flag&32, checksum=flag&4
    if (!single) {
      const w=take(1)[0]
      if ((2**(10+(w>>3)))*(1+(w&7)/8)>64*1024**2) throw new Error('rescueWindow')
    }
    const dictionary=[0,1,2,4][flag&3]
    if (dictionary && take(dictionary).readUIntLE(0,dictionary)) throw new Error('rescueDictionary')
    const width=[single?1:0,2,4,8][flag>>6]
    const expected=width===0 ? null : width===8 ? Number(take(8).readBigUInt64LE()) :
      take(width).readUIntLE(0,width)+(width===2?256:0)
    if (expected>rescueLimits.stream) throw new Error('rescueLimit')
    if (single && expected>64*1024**2) throw new Error('rescueWindow')
    let last
    do {
      if (++blocks>1_000_000) throw new Error('rescueLimit')
      const h=take(3).readUIntLE(0,3),type=(h>>1)&3,size=h>>3
      if (type===3 || size>128*1024) throw new Error('rescueCompression')
      last=h&1
      at+=type===1?1:size
    } while (!last)
    if (checksum) at+=4
    if (at>length) throw new Error('rescueCompression')
    yield {start,end:at,expected}
  }
}

async function inflateRows(reader,fd,range,decoder) {
  let count=0
  try {
    await pipeline(chunks(fd,range.start,range.end),decoder,async stream=>{
      for await (const bytes of stream) {
        count+=bytes.length
        reader.push(bytes)
      }
    })
  } catch (e) {
    if (['rescueChanged','rescueLimit','mixedLog'].includes(e.message)) throw e
    throw new Error('rescueCompression')
  }
  if (range.expected!=null && count!==range.expected) throw new Error('rescueCompression')
}

export async function readRescueFile(file) {
  const original=lstatSync(file)
  if (!original.isFile() || original.nlink!==1) throw new Error('rescueFile')
  if (original.size>rescueLimits.stream) throw new Error('rescueLimit')
  const fd=openSync(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0))
  try {
    const stat=fstatSync(fd)
    if (!stat.isFile() || stat.nlink!==1 || stat.size!==original.size || stat.ino!==original.ino ||
        stat.dev!==original.dev || stat.mtimeMs!==original.mtimeMs) throw new Error('rescueChanged')
    const compression=/\.zst(d)?$/i.test(file)?'zstd':/\.gz$/i.test(file)?'gzip':'plain'
    let log
    if (/\.json$/i.test(file)) {
      if (stat.size>rescueLimits.document) throw new Error('rescueLimit')
      log=rescueDocument(fill(fd,Buffer.allocUnsafe(stat.size),0))
    } else {
      const reader=makeRescueReader(compression)
      if (compression==='zstd') {
        if (!zlib.createZstdDecompress || !zlib.constants.ZSTD_d_windowLogMax)
          throw new Error('rescueRuntime')
        for (const range of zstdRanges(fd,stat.size)) {
          const decoder=zlib.createZstdDecompress({
            chunkSize:256*1024, params:{[zlib.constants.ZSTD_d_windowLogMax]:26}
          })
          await inflateRows(reader,fd,range,decoder)
        }
      } else if (compression==='gzip') {
        await inflateRows(reader,fd,{start:0,end:stat.size},zlib.createGunzip({chunkSize:256*1024}))
      } else {
        const scratch=Buffer.allocUnsafe(512*1024)
        for (let at=0;at<stat.size;at+=scratch.length)
          reader.push(fill(fd,scratch.subarray(0,Math.min(scratch.length,stat.size-at)),at))
      }
      log=reader.finish()
    }
    const end=fstatSync(fd)
    if (end.size!==stat.size || end.mtimeMs!==stat.mtimeMs || end.nlink!==1) throw new Error('rescueChanged')
    return log
  } finally { closeSync(fd) }
}
