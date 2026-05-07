# fix_images.py
import os
from PIL import Image

image_folder = r"C:\Users\SOLOMON MEHABAW\OneDrive\Desktop\homeAuto\src\Image"

for filename in os.listdir(image_folder):
    if filename.lower().endswith(('.jpg', '.jpeg', '.png')):
        path = os.path.join(image_folder, filename)
        print(f"Fixing: {filename}")
        
        try:
            img = Image.open(path)
            if img.mode != 'RGB':
                img = img.convert('RGB')
            # Save as new file
            new_path = os.path.join(image_folder, f"fixed_{filename}")
            img.save(new_path, 'JPEG', quality=95)
            print(f"  ✅ Fixed: {new_path}")
        except Exception as e:
            print(f"  ❌ Error: {e}")