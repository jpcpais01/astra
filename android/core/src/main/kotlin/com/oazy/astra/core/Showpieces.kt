package com.oazy.astra.core

/**
 * What OpenNGC can't tell us: which objects observers actually seek out, their everyday names, and a few missing or
 * misleading sizes and magnitudes. Magnitudes given here for nebulae are approximate totals over the listed size.
 */
internal object Showpieces {
    /** @property tier 1 = the best-known sights, 2 = well worth a look, 0 = only a correction */
    class Entry(val tier: Int, val name: String?, val mag: Double?, val a: Double?, val b: Double?, val type: String?)

    /** Duplicates of, or fragments inside, an object listed elsewhere */
    val hidden = setOf("IC 4703", "NGC 2237", "NGC 2246", "NGC 6995", "B033", "NGC 1432", "NGC 1435", "IC 349", "C099")

    // id | tier | name | mag | a | b | type   (empty = keep the catalogue's value)
    val entries: Map<String, Entry> = """
        NGC 1976|1|Orion Nebula||||
        NGC 224|1|Andromeda Galaxy||||
        Mel022|1|Pleiades||||
        NGC 598|1|Triangulum Galaxy||||
        NGC 6205|1|Hercules Cluster||||
        NGC 5194|1|Whirlpool Galaxy||||
        NGC 6720|1|Ring Nebula||||
        NGC 6853|1|Dumbbell Nebula||||
        NGC 6523|1|Lagoon Nebula|||30|
        NGC 6514|1|Trifid Nebula|7.0|||
        NGC 6611|1|Eagle Nebula||35|28|cluster+neb
        NGC 6618|1|Omega Nebula|6.5|20|15|
        NGC 3031|1|Bode's Galaxy||||
        NGC 3034|1|Cigar Galaxy||||
        NGC 5457|1|Pinwheel Galaxy||||
        NGC 4594|1|Sombrero Galaxy||||
        NGC 1952|1|Crab Nebula||||
        NGC 2238|1|Rosette Nebula||||
        NGC 7000|1|North America Nebula|4.0|120|100|
        NGC 6960|1|Western Veil Nebula|7.0|70|8|
        NGC 6992|1|Eastern Veil Nebula|7.0|||
        NGC 5139|1|Omega Centauri|3.9|36||
        NGC 104|1|47 Tucanae||||
        NGC 3372|1|Carina Nebula||||
        ESO056-115|1|Large Magellanic Cloud||||
        C014|1|Double Cluster|3.7|60|30|open
        IC 434|1|Horsehead Nebula|7.3|60|20|
        NGC 292|2|Small Magellanic Cloud||||
        NGC 2632|2|Beehive Cluster||||
        C041|2|Hyades|0.5|||
        Mel111|2|Coma Star Cluster|1.8|||
        IC 2602|2|Southern Pleiades|1.9|||
        NGC 4755|2|Jewel Box|4.2|||
        NGC 6656|2|Sagittarius Cluster|5.1|32||
        NGC 7078|2|Great Pegasus Cluster||||
        NGC 5904|2|Rose Cluster||||
        NGC 5272|2|||||
        NGC 6341|2|||||
        NGC 7089|2|||||
        NGC 6121|2|||||
        NGC 6405|2|Butterfly Cluster||||
        NGC 6475|2|Ptolemy's Cluster||80||
        NGC 6705|2|Wild Duck Cluster||||
        NGC 2168|2|Shoe-Buckle Cluster|5.3|28||
        NGC 2099|2|Salt and Pepper Cluster||||
        NGC 1960|2|Pinwheel Cluster||||
        NGC 1912|2|Starfish Cluster||||
        NGC 2287|2|Little Beehive||||
        NGC 2437|2|||||
        NGC 1039|2|||||
        NGC 457|2|Owl Cluster||||
        NGC 7789|2|Caroline's Rose||||
        NGC 5055|2|Sunflower Galaxy||||
        NGC 4826|2|Black Eye Galaxy||||
        NGC 3623|2|||||
        NGC 3627|2|||||
        NGC 3628|2|Hamburger Galaxy||||
        NGC 4258|2|||||
        NGC 5236|2|Southern Pinwheel||||
        NGC 5128|2|Centaurus A|6.8|||
        NGC 253|2|Sculptor Galaxy|7.2|||
        NGC 891|2|Silver Sliver Galaxy||||
        NGC 4565|2|Needle Galaxy|9.6|||
        NGC 4631|2|Whale Galaxy||||
        NGC 6946|2|Fireworks Galaxy||||
        NGC 7331|2|||||
        NGC 3587|2|Owl Nebula||||
        NGC 650|2|Little Dumbbell Nebula||||
        NGC 7293|2|Helix Nebula||||
        NGC 2392|2|Eskimo Nebula||||
        NGC 6543|2|Cat's Eye Nebula||||
        NGC 7009|2|Saturn Nebula||||
        NGC 7662|2|Blue Snowball||||
        NGC 2068|2|||||
        NGC 2024|2|Flame Nebula|7.2|30|30|
        NGC 1977|2|Running Man Nebula|7.0|20|15|reflection
        NGC 1982|2|De Mairan's Nebula||||
        NGC 1499|2|California Nebula|5.0|||
        NGC 2174|2|Monkey Head Nebula|6.8|40|30|
        NGC 2264|2|Christmas Tree Cluster||20|20|open
        IC 1805|2|Heart Nebula||100|90|
        IC 1848|2|Soul Nebula||60|30|
        IC 405|2|Flaming Star Nebula|7.0|37|19|
        IC 443|2|Jellyfish Nebula|7.8|||
        IC 5070|2|Pelican Nebula||||
        IC 5146|2|Cocoon Nebula||12|12|
        NGC 6888|2|Crescent Nebula||||
        NGC 7023|2|Iris Nebula||18|18|reflection
        NGC 7635|2|Bubble Nebula||||
        NGC 2070|2|Tarantula Nebula||40|25|
        NGC 6357|2|War and Peace Nebula|7.0|40|30|
        C009|2|Cave Nebula|7.7|50|30|
        NGC 1909|0|Witch Head Nebula|7.5|180|60|
        NGC 6188|0|Rim Nebula|7.0|||
        HCG092|0|Stephan's Quintet|12.0|||
        IC 4604|0|Rho Ophiuchi Nebula|||40|reflection
        IC 2944|0|Running Chicken Nebula|4.5|75|75|
        NGC 6171|0||7.9|||
        NGC 6266|0||6.5|||
        NGC 6637|0||7.6|||
        NGC 6681|0||7.9|||
        NGC 6838|0||8.2|||
    """.trimIndent().lines().associate { line ->
        val f = line.trim().split("|")
        fun n(i: Int) = f.getOrNull(i)?.toDoubleOrNull()
        f[0] to Entry(f[1].toInt(), f[2].ifEmpty { null }, n(3), n(4), n(5), f.getOrNull(6)?.ifEmpty { null })
    }

    /** Popular targets that OpenNGC files without enough data to use */
    val extra = listOf(
        nebula("NGC 281", "Pacman Nebula", 13.25, 56.62, 7.4, 35.0, 30.0, "Cas"),
        nebula("IC 1396", "Elephant's Trunk Nebula", 324.75, 57.50, 5.0, 170.0, 140.0, "Cep"),
        nebula("IC 2177", "Seagull Nebula", 106.10, -10.70, 6.2, 120.0, 40.0, "Mon"),
        nebula("NGC 6334", "Cat's Paw Nebula", 260.20, -35.80, 7.0, 40.0, 23.0, "Sco"),
    )
    private fun nebula(id: String, name: String, ra: Double, dec: Double, mag: Double, a: Double, b: Double, con: String) =
        Target("dso:$id", Kind.DSO, name, id, "nebula", ra, dec, radecToVec(ra, dec), mag, a, b, con = con, common = true, tier = 2, fold = fold("$name | $id"))
}
