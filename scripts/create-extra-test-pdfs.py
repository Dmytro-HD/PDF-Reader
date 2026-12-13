"""Optional native QA fixtures. Requires Pillow, pypdf and reportlab.

Install optional test tools into test-results/tools, never the runtime app.
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path('test-results/tools').resolve()))
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

folder = Path('test-results/fixtures')
folder.mkdir(parents=True, exist_ok=True)
font_path = Path('C:/Windows/Fonts/arial.ttf')
font = ImageFont.truetype(str(font_path), 30)
images = []
for number in range(2):
    image = Image.new('RGB', (600, 1800), '#f8f3e6')
    draw = ImageDraw.Draw(image)
    for panel in range(4):
        top = 40 + panel * 430
        draw.rounded_rectangle((45, top, 555, top + 390), 20, fill=['#d2e4c2', '#8abb9e'][panel % 2])
        draw.text((65, top + 100), f'Скан: сторінка {number + 1}', font=font, fill='#183129')
        draw.text((65, top + 160), f'Панель {panel + 1} — привіт!', font=font, fill='#183129')
    images.append(image)
images[0].save(folder / 'scan-ukrainian.pdf', save_all=True, append_images=images[1:])

pdfmetrics.registerFont(TTFont('UkrainianTest', str(font_path)))
pdf = canvas.Canvas(str(folder / 'text-ukrainian.pdf'), pagesize=(600, 1000))
pdf.setFont('UkrainianTest', 24)
for number, line in enumerate(['Український текст у PDF', 'Ґанок, єнот, їжак, ідея.', 'Читання без мережі.', 'Ширина та закладки збережені.']):
    pdf.drawString(40, 900 - number * 80, line)
pdf.showPage()
pdf.save()

writer = PdfWriter()
for page in PdfReader(folder / 'manhwa-demo.pdf').pages:
    writer.add_page(page)
writer.encrypt('reader-test')
with (folder / 'password.pdf').open('wb') as stream:
    writer.write(stream)
print('Created scan, Ukrainian text and password-protected test PDFs.')
