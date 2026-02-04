import zlib
import struct
import os

def make_png(width, height):
    # Signature
    png = b'\x89PNG\r\n\x1a\n'
    
    # IHDR
    ihdr_data = struct.pack('!IIBBBBB', width, height, 8, 6, 0, 0, 0)
    ihdr_crc = zlib.crc32(b'IHDR' + ihdr_data) & 0xffffffff
    png += struct.pack('!I', len(ihdr_data)) + b'IHDR' + ihdr_data + struct.pack('!I', ihdr_crc)
    
    # IDAT (Blue pixels with full alpha)
    # RGBA, 4 bytes per pixel.
    # Color: R=59, G=130, B=246 (0x3B82F6), A=255 (0xFF)
    
    # Simple optimization: One scanline, repeated.
    line_data = b'\x00' + b'\x3B\x82\xF6\xFF' * width
    raw_data = line_data * height
    compressed = zlib.compress(raw_data)
    idat_crc = zlib.crc32(b'IDAT' + compressed) & 0xffffffff
    png += struct.pack('!I', len(compressed)) + b'IDAT' + compressed + struct.pack('!I', idat_crc)
    
    # IEND
    iend_crc = zlib.crc32(b'IEND') & 0xffffffff
    png += struct.pack('!I', 0) + b'IEND' + struct.pack('!I', iend_crc)
    
    return png

if not os.path.exists('src-tauri/icons'):
    os.makedirs('src-tauri/icons')

# Generate a master 1024x1024 icon
with open('src-tauri/icons/icon_1024.png', 'wb') as f:
    f.write(make_png(1024, 1024))

print("Master icon generated.")
