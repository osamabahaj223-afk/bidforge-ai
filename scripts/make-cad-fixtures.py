# Makes tests/fixtures/cad/synthetic-warehouse-r2018.dxf, a made-up drawing for the DXF reader tests.
# Run: python3 -m pip install ezdxf==1.4.2 && python3 scripts/make-cad-fixtures.py tests/fixtures/cad
# Nothing in it comes from a real project.
import sys, ezdxf
from ezdxf.enums import TextEntityAlignment
out = sys.argv[1]
def build(version, path, arabic=True):
    doc = ezdxf.new(version, setup=True, units=4)
    for name in ['A-ANNO-NOTE','A-TTLB','A-DIMS','A-WALL']:
        doc.layers.add(name)
    tb = doc.blocks.new('TITLE_BLOCK_A1')
    tb.add_text('DRAWING TITLE', dxfattribs={'layer':'A-TTLB','height':2.5}).set_placement((0,10))
    tb.add_attdef('DWG_NO', (0,5), dxfattribs={'layer':'A-TTLB'})
    tb.add_attdef('TITLE', (0,0), dxfattribs={'layer':'A-TTLB'})
    tb.add_attdef('REV', (0,-5), dxfattribs={'layer':'A-TTLB'})
    msp = doc.modelspace()
    ref = msp.add_blockref('TITLE_BLOCK_A1', (500,0))
    ref.add_auto_attribs({'DWG_NO':'BF-TEST-ARC-0001','TITLE':'WAREHOUSE GROUND FLOOR PLAN','REV':'C'})
    msp.add_text('LOADING BAY 01', dxfattribs={'layer':'A-ANNO-NOTE','height':3}).set_placement((10,10))
    msp.add_text('%%c150 PVC DRAIN, 2%% FALL, 90%%d BEND', dxfattribs={'layer':'A-ANNO-NOTE','height':2}).set_placement((10,20))
    msp.add_mtext('{\\fArial|b1;GENERAL NOTES}\\P1. THE CONTRACTOR SHALL VERIFY ALL DIMENSIONS ON SITE.\\P2. FIRE RATED DOORS SHALL BE \\S1/2; HOUR MINIMUM.', dxfattribs={'layer':'A-ANNO-NOTE'}).set_location((10,40))
    if arabic:
        msp.add_text('مستودع رقم ٣', dxfattribs={'layer':'A-ANNO-NOTE','height':3}).set_placement((10,60))
    msp.add_line((0,0),(6000,0), dxfattribs={'layer':'A-WALL'})
    d = msp.add_linear_dim(base=(0,-20), p1=(0,0), p2=(6000,0), dxfattribs={'layer':'A-DIMS'}); d.render()
    d2 = msp.add_linear_dim(base=(0,-40), p1=(0,0), p2=(2500,0), text='<> CLEAR', dxfattribs={'layer':'A-DIMS'}); d2.render()
    doc.saveas(path)
build('R2018', out + '/synthetic-warehouse-r2018.dxf')
