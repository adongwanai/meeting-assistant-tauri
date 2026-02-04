from PIL import Image
import os

master_path = 'src-tauri/icons/icon_1024.png'

try:
    img = Image.open(master_path)
    img = img.convert('RGBA')
    img.save(master_path, 'PNG')
    print(f"Successfully converted {master_path} to RGBA PNG.")
except Exception as e:
    print(f"Failed to convert icon: {e}")
