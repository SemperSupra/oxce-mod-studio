#include <charconv>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <limits>
#include "c4/charconv.hpp"

#ifndef PROBE_EXPECT_LOSS
#define PROBE_EXPECT_LOSS 0
#endif

template<class T> bool equal_bits(T a, T b) { return std::memcmp(&a, &b, sizeof(T)) == 0; }
template<class T> bool parse(c4::csubstr s, T* value);
template<> bool parse<float>(c4::csubstr s, float* value) { return c4::atof(s, value); }
template<> bool parse<double>(c4::csubstr s, double* value) { return c4::atod(s, value); }

template<class T> bool check(T value, bool print) {
    char written[512], standard[512];
    const size_t count = c4::to_chars(c4::substr(written, sizeof(written)), value);
    if (count >= sizeof(written)) return false;
    const auto direct = std::to_chars(standard, standard + sizeof(standard), value, std::chars_format::general);
    if (direct.ec != std::errc()) return false;
    T parsed{}, nativeParsed{};
    const bool nativeExact = parse(c4::csubstr(standard, static_cast<size_t>(direct.ptr-standard)), &nativeParsed) && equal_bits(value, nativeParsed);
    if (!nativeExact) return false;
    const bool exact = parse(c4::csubstr(written,count), &parsed) && equal_bits(value,parsed);
    if (print) std::printf("{\"c4\":\"%.*s\",\"stdlib\":\"%.*s\",\"exact\":%s}",
        static_cast<int>(count),written,static_cast<int>(direct.ptr-standard),standard,exact?"true":"false");
    return exact;
}

int main() {
    const double examples[] = {0.36360236218589903,0.02222405161826715,-0.36360236218589903,
        0.0,-0.0,0.1,1.0/3.0,std::numeric_limits<double>::min(),std::numeric_limits<double>::denorm_min(),
        std::numeric_limits<double>::max(),std::numeric_limits<double>::epsilon()};
    unsigned checked=0,losses=0;
    std::printf("{\"cpp\":%ld,\"c4StdWriter\":%d,\"c4FastFloatReader\":%d,\"expectedLoss\":%s,\"examples\":[",
        static_cast<long>(__cplusplus),C4CORE_HAVE_STD_TOCHARS,C4CORE_HAVE_FAST_FLOAT,PROBE_EXPECT_LOSS?"true":"false");
    for (double value:examples) {
        if(checked)std::printf(",");if(!check(value,true))++losses;++checked;
    }
    // Deterministic finite bit patterns exercise magnitudes and subnormals,
    // independently of the two geographic values found by the actual game test.
    uint64_t bits=0x9e3779b97f4a7c15ULL;
    for(unsigned i=0;i<4096;++i) {
        bits^=bits<<13;bits^=bits>>7;bits^=bits<<17;
        double d;std::memcpy(&d,&bits,sizeof(d));
        if(std::isfinite(d)){if(!check(d,false))++losses;++checked;}
        const uint32_t fb=static_cast<uint32_t>(bits);float f;std::memcpy(&f,&fb,sizeof(f));
        if(std::isfinite(f)){if(!check(f,false))++losses;++checked;}
    }
    std::printf("],\"checked\":%u,\"roundtripLosses\":%u}\n",checked,losses);
    if(PROBE_EXPECT_LOSS)return C4CORE_HAVE_STD_TOCHARS==0&&losses>0?0:1;
    return C4CORE_HAVE_STD_TOCHARS==1&&C4CORE_HAVE_FAST_FLOAT==1&&losses==0?0:1;
}
