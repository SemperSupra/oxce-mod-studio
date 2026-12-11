#include <algorithm>
#include <array>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <tuple>
#include <vector>

using Uint8 = std::uint8_t;
using Exception = std::runtime_error;

struct FileMap
{
    static auto getIStream(const std::string &name)
    {
        return std::make_unique<std::ifstream>(name, std::ios::binary);
    }
};

struct Surface
{
    int width;
    std::vector<Uint8> pixels;

    Surface(int w, int h) : width(w), pixels(w * h) {}
    void lock() {}
    void unlock() {}
    void loadScr(const std::string &filename);
    void loadRaw(const std::vector<char> &bytes);
    void rawCopy(const std::vector<char> &bytes)
    {
        if (bytes.size() != pixels.size())
            throw Exception("unexpected SCR test buffer size");
        std::copy(bytes.begin(), bytes.end(), pixels.begin());
    }
    void setPixelIterative(int *x, int *y, Uint8 value)
    {
        pixels.at(*y * width + *x) = value;
        if (++*x == width)
        {
            *x = 0;
            ++*y;
        }
    }
};

struct SurfaceSet
{
    int _width = 32;
    int _height = 40;
    std::vector<Surface> _frames;
    void loadPck(const std::string &, const std::string &);
};

enum TilePart { O_FLOOR, O_WESTWALL, O_NORTHWALL, O_OBJECT, O_MAX };
using Position = std::tuple<int, int, int>;
struct MapData {};

struct Tile
{
    std::array<unsigned int, O_MAX> parts{};
    bool discovered = false;
    void setMapData(MapData *, unsigned int id, int, TilePart part) { parts.at(part) = id; }
    void setDiscovered(bool value, TilePart) { discovered = value; }
};

struct MapSave
{
    std::map<Position, Tile> tiles;
    Tile *getTile(Position pos) { return &tiles[pos]; }
};

struct RuleTerrain
{
    MapData record;
    MapData *getMapData(unsigned int *, int *) { return &record; }
};

struct MapBlock
{
    int height = 0;
    void setSizeZ(int value) { height = value; }
    bool isFloorRevealed(int z) { return z == 2; }
};

#include "stock-pck.inc"
#include "stock-scr.inc"

void readMap(const std::string &filename)
{
    int sizex, sizey, sizez;
    const int xoff = 4, yoff = 7, zoff = 1;
    int x = xoff, y = yoff, z = zoff;
    char size[3];
    unsigned char value[4];
    unsigned int terrainObjectID;
    auto mapFile = FileMap::getIStream(filename);
    MapSave save, *_save = &save;
    RuleTerrain terrainValue, *terrain = &terrainValue;
    MapBlock block, *mapblock = &block;
    const int mapDataSetOffset = 0;
    const bool discovered = false;

    #include "stock-map-header.inc"
    if (sizex != 3 || sizey != 2 || block.height != 2)
        throw Exception("unexpected synthetic block dimensions");
    z += sizez - 1;
    #include "stock-map-tiles.inc"

    for (const auto &[position, tile] : save.tiles)
    {
        const auto [column, row, level] = position;
        std::cout << column << ',' << row << ',' << level;
        for (auto part : tile.parts)
            std::cout << ',' << part;
        std::cout << ',' << tile.discovered << '\n';
    }
}

int main(int argc, char **argv)
{
    if (argc == 3 && std::string(argv[1]) == "map")
    {
        readMap(argv[2]);
        return 0;
    }
    if (argc == 5 && std::string(argv[1]) == "scr")
    {
        Surface surface(std::stoi(argv[3]), std::stoi(argv[4]));
        surface.loadScr(argv[2]);
        std::cout.write(reinterpret_cast<const char *>(surface.pixels.data()), surface.pixels.size());
        return 0;
    }
    if (argc != 5 || std::string(argv[1]) != "pck")
        return 2;
    SurfaceSet set;
    set._height = std::stoi(argv[4]);
    set.loadPck(argv[2], argv[3]);
    for (const auto &frame : set._frames)
        std::cout.write(reinterpret_cast<const char *>(frame.pixels.data()), frame.pixels.size());
}
