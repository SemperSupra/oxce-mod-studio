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
constexpr int LOG_INFO = 0;
auto &Log(int) { return std::cerr; }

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
    std::string getName() const { return "synthetic"; }
    int getSizeX() const { return 3; }
    int getSizeY() const { return 2; }
    int getSizeZ() const { return height; }
    void setSizeZ(int value) { height = value; }
    bool isFloorRevealed(int z) { return z == 2; }
};

struct Node
{
    int id = 0, segment = 0;
    Position position{};
    std::array<int, 5> properties{};
    std::vector<int> links;
    bool dummy = false;

    Node() = default;
    Node(int index, Position pos, int seg, int type, int rank, int flags, int reserved, int priority)
        : id(index), segment(seg), position(pos), properties{type, rank, flags, reserved, priority} {}
    std::vector<int> *getNodeLinks() { return &links; }
    void setDummy(bool value) { dummy = value; }
    bool isDummy() const { return dummy; }
};

struct RouteSave
{
    std::vector<Node *> nodes{new Node};
    ~RouteSave()
    {
        for (auto *node : nodes)
            delete node;
    }
    std::vector<Node *> *getNodes() { return &nodes; }
};

struct BattlescapeGenerator
{
    RouteSave *_save;
    void loadRMP(MapBlock *, int, int, int, int);
};

#include "stock-pck.inc"
#include "stock-scr.inc"
#include "stock-rmp.inc"
#include "stock-mcd.inc"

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

void readRoutes()
{
    RouteSave save;
    MapBlock block;
    block.setSizeZ(2);
    BattlescapeGenerator{&save}.loadRMP(&block, 4, 7, 1, 23);
    for (std::size_t i = 1; i < save.nodes.size(); ++i)
    {
        const auto &node = *save.nodes[i];
        if (node.dummy)
        {
            std::cout << i << ",dummy\n";
            continue;
        }
        const auto [x, y, z] = node.position;
        std::cout << node.id << ',' << x << ',' << y << ',' << z << ',' << node.segment;
        for (auto prop : node.properties)
            std::cout << ',' << prop;
        for (auto link : node.links)
            std::cout << ',' << link;
        std::cout << '\n';
    }
}

void readTerrain(const std::string &filename)
{
    auto file = FileMap::getIStream(filename);
    MCD record;
    while (file->read(reinterpret_cast<char *>(&record), sizeof(record)))
        std::cout << sizeof(record) << ',' << int(record.Frame[0]) << ',' << int(record.Frame[7]) << ','
                  << int(record.LOFT[0]) << ',' << int(record.LOFT[11]) << ',' << record.ScanG << ','
                  << int(record.TU_Walk) << ',' << int(record.T_Level) << ',' << int(record.Tile_Type) << '\n';
}

int main(int argc, char **argv)
{
    if (argc == 3 && std::string(argv[1]) == "map")
    {
        readMap(argv[2]);
        return 0;
    }
    if (argc == 2 && std::string(argv[1]) == "rmp")
    {
        readRoutes();
        return 0;
    }
    if (argc == 3 && std::string(argv[1]) == "mcd")
    {
        readTerrain(argv[2]);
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
