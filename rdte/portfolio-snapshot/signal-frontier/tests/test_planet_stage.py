import importlib.util
import pathlib
import tempfile
import unittest

ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("qualify",ROOT/"scripts/qualify-signal-frontier-source.py")
q=importlib.util.module_from_spec(spec)
spec.loader.exec_module(q)


class PlanetStageTests(unittest.TestCase):
    def fixture(self, root):
        mod=root/"mod";data=root/"data";gen=root/"gen"
        for p in (mod/"Ruleset",data/"GEOGRAPH",data/"GEODATA",gen):
            p.mkdir(parents=True)
        old=b"fontName: Font.dat\n"+q.PLANET_PLACEHOLDER+b"musics:\n  - type: GMGEO1\n"
        (mod/"Ruleset/11-display.rul").write_bytes(old)
        (data/"GEOGRAPH/TEXTURE.DAT").write_bytes(bytes(1024))
        (data/"GEODATA/PALETTES.DAT").write_bytes(bytes(3870))
        node=b"# Generated\nglobe:\n  polygons:\n"+b"    - [0, 0, 0, 1, 0, 1, 1]\n"*1001
        (gen/"12-planet.rul").write_bytes(node)
        (gen/"TEXTURE.DAT").write_bytes(bytes([145])*18432)
        pal=bytearray(3870);pal[192*3:224*3]=bytes([20])*96
        (gen/"PALETTES.DAT").write_bytes(pal)
        return mod,data,gen,old,node

    def test_exact_replacement_and_no_unrelated_bytes(self):
        with tempfile.TemporaryDirectory() as d:
            mod,data,gen,old,node=self.fixture(pathlib.Path(d))
            result=q.apply_planet_overlay(mod,data,gen)
            self.assertEqual((mod/"Ruleset/11-display.rul").read_bytes(),old.replace(q.PLANET_PLACEHOLDER,node+b"\n"))
            self.assertEqual(len(result),3)
            self.assertEqual((data/"GEOGRAPH/TEXTURE.DAT").stat().st_size,18432)

    def test_fail_closed_on_stale_globe_or_outside_palette(self):
        for defect in ("stale", "palette"):
            with self.subTest(defect=defect), tempfile.TemporaryDirectory() as d:
                mod,data,gen,old,node=self.fixture(pathlib.Path(d))
                target=mod/"Ruleset/11-display.rul"
                if defect=="stale":
                    target.write_bytes(old.replace(b"countryColor: 206",b"countryColor: 17"))
                else:
                    p=gen/"PALETTES.DAT";b=bytearray(p.read_bytes());b[0]=1;p.write_bytes(b)
                before=target.read_bytes()
                with self.assertRaises(RuntimeError): q.apply_planet_overlay(mod,data,gen)
                self.assertEqual(target.read_bytes(),before)
                self.assertEqual((data/"GEOGRAPH/TEXTURE.DAT").stat().st_size,1024)
