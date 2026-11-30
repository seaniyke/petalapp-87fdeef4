import json, pathlib, sys
from PIL import Image
platform=sys.argv[1]
image=Image.open('icon.png').convert('RGBA')
if image.size != (1024,1024): raise SystemExit('Upload a 1024 x 1024 app icon')
base=pathlib.Path('build-shell')
if platform == 'android':
    for density,px in {'mdpi':48,'hdpi':72,'xhdpi':96,'xxhdpi':144,'xxxhdpi':192}.items():
        directory=base/'android/app/src/main/res'/('mipmap-'+density);directory.mkdir(parents=True,exist_ok=True)
        for name in ['ic_launcher.png','ic_launcher_round.png']:image.resize((px,px),Image.Resampling.LANCZOS).save(directory/name)
    import shutil
    shutil.rmtree(base/'android/app/src/main/res/mipmap-anydpi-v26',ignore_errors=True)
else:
    directory=base/'ios/App/App/Assets.xcassets/AppIcon.appiconset'
    contents=json.loads((directory/'Contents.json').read_text())
    for item in contents['images']:
        size=int(float(item.get('size','1024x1024').split('x')[0])*float(item.get('scale','1x').rstrip('x')))
        filename=item.get('filename') or f'icon-{size}.png';item['filename']=filename
        # iOS icons must be opaque.
        background=Image.new('RGB',image.size,json.loads((base/'dev54.generated.json').read_text())['backgroundColor']);background.paste(image,mask=image.getchannel('A'))
        background.resize((size,size),Image.Resampling.LANCZOS).save(directory/filename)
    (directory/'Contents.json').write_text(json.dumps(contents,indent=2))
