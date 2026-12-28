// The towns the City field suggests, by district. Client-safe data, no logic.
//
// "Tangalle|Tangalla" is a town and another spelling of it: a typed "Tangalla" is saved as
// Tangalle. "~" marks a place that only helps to find the town: "Mabola" suggests Wattala, but
// is saved as typed. Partly from github.com/madurapa/sri-lanka-provinces-districts-cities
// (MIT, Copyright (c) 2016 Maduka Jayalath); its districts were corrected. See decision 0041.

export const townsByDistrict: Record<string, string> = {
  Colombo: `
    Athurugiriya; Avissawella|~Seethawakapura; Battaramulla; Boralesgamuwa; Colombo; Colombo
    1 (Fort)|Fort; Colombo 2 (Slave Island)|Slave Island|Kompannavidiya; Colombo 3
    (Kollupitiya)|Colpetty|Kollupitiya; Colombo 4 (Bambalapitiya)|Bambalapitiya; Colombo 5
    (Havelock Town)|Havelock Town|~Narahenpita|~Kirulapone; Colombo 6
    (Wellawatta)|Wellawatta|Wellawatte; Colombo 7 (Cinnamon Gardens)|Cinnamon Gardens;
    Colombo 8 (Borella)|Borella; Colombo 9 (Dematagoda)|Dematagoda; Colombo 10
    (Maradana)|Maradana; Colombo 11 (Pettah)|Pettah; Colombo 12 (Hulftsdorp)|Hulftsdorp;
    Colombo 13 (Kotahena)|Kotahena; Colombo 14 (Grandpass)|Grandpass; Colombo 15
    (Modara)|Modara|~Mattakkuliya|~Mutwal; Dehiwala; Hanwella; Homagama; Kaduwela; Kesbewa;
    Kolonnawa; Kosgama; Kottawa; Maharagama; Malabe; Mattegoda; Moratuwa; Mount Lavinia|Mt
    Lavinia; Mulleriyawa|Mulleriyawa New Town; Nugegoda; Padukka; Pannipitiya; Piliyandala;
    Polgasowita; Rajagiriya; Ratmalana; Sri Jayawardenepura Kotte|Kotte|Sri Jayawardenepura;
    Waga; Wellampitiya`,
  Gampaha: `
    Attanagalla; Biyagama; Delgoda; Divulapitiya; Dompe; Ekala; Gampaha; Ganemulla; Ja-Ela;
    Kadawatha; Kandana; Katunayake; Kelaniya; Kiribathgoda; Kirindiwela; Kochchikade;
    Kotugoda; Makola; Malwana; Minuwangoda; Mirigama; Negombo; Nittambuwa; Pamunugama;
    Pasyala; Peliyagoda; Pugoda; Raddolugama; Ragama; Seeduwa; Thihariya; Udugampola;
    Veyangoda; Wattala|~Mabola; Weliveriya; Yakkala`,
  Kalutara: `
    Agalawatta; Aluthgama|Alutgama; Baduraliya; Bandaragama; Beruwala|Beruwela;
    Bulathsinhala; Dharga Town; Dodangoda; Horana; Ingiriya; Kalutara; Maggona;
    Matugama|Mathugama; Meegahatenna; Moragahahena; Neboda; Paiyagala|Payagala; Panadura;
    Wadduwa; Waskaduwa`,
  Kandy: `
    Akurana; Ampitiya; Ankumbura; Deltota; Digana; Galagedara; Galaha; Gampola; Gelioya;
    Hataraliyadda|Hatharaliyadda; Kadugannawa; Kandy; Katugastota; Kundasale; Madawala
    Bazaar|Madawala; Menikhinna; Nawalapitiya; Peradeniya; Pilimatalawa|Pilimathalawa;
    Poojapitiya|Pujapitiya; Pussellawa; Talatuoya; Teldeniya; Ududumbara; Wattegama`,
  Matale: `
    Dambulla; Galewela; Laggala Pallegama; Matale; Naula; Palapathwela; Rattota; Sigiriya;
    Ukuwela; Wilgamuwa; Yatawatta`,
  "Nuwara Eliya": `
    Bogawantalawa; Dikoya|Dickoya; Ginigathena|Ginigathhena; Hanguranketha; Hatton;
    Kandapola; Kotagala; Kotmale; Lindula; Maskeliya; Nanuoya; Nuwara Eliya;
    Padiyapelella; Pundaluoya; Ragala; Ramboda; Rikillagaskada; Talawakele|Thalawakele;
    Udapussallawa; Walapane; Watawala`,
  Galle: `
    Ahangama; Akmeemana; Ambalangoda; Baddegama; Balapitiya; Batapola; Bentota; Elpitiya;
    Galle; Habaraduwa; Hikkaduwa; Hiniduma; Imaduwa; Karandeniya; Karapitiya; Kosgoda;
    Neluwa; Pitigala; Rathgama; Udugama; Unawatuna; Uragasmanhandiya; Wanduramba;
    Yakkalamulla`,
  Matara: `
    Akuressa; Deiyandara; Deniyaya; Devinuwara|Dondra; Dikwella; Gandara; Hakmana;
    Kamburupitiya; Kotapola; Matara; Mirissa; Morawaka; Pitabeddara; Thihagoda; Urubokka;
    Weligama`,
  Hambantota: `
    Ambalantota; Angunakolapelessa; Beliatta; Hambantota; Hungama; Katuwana; Lunugamvehera;
    Middeniya; Ranna; Sooriyawewa|Suriyawewa; Tangalle|Tangalla; Tissamaharama; Walasmulla;
    Weeraketiya`,
  Jaffna: `
    Atchuveli; Chankanai; Chavakachcheri; Chunnakam; Delft; Jaffna|Yazhpanam;
    Kankesanthurai|KKS; Karainagar; Karaveddi; Kayts; Kodikamam; Kokuvil; Kondavil; Kopay;
    Manipay; Nallur; Nelliady; Pandaterippu; Point Pedro; Sandilipay;
    Thellippalai|Tellippalai; Thirunelvely|Tirunelveli; Urumpirai; Vaddukoddai;
    Valvettithurai; Velanai`,
  Kilinochchi: `
    Kandavalai; Kilinochchi; Pallai; Paranthan; Poonakary|Pooneryn`,
  Mullaitivu: `
    Mankulam; Mullaitivu|Mullativu|Mullathivu; Mulliyawalai; Oddusuddan|Oddusudan;
    Puthukkudiyiruppu|PTK; Thunukkai; Welioya`,
  Mannar: `
    Adampan; Madhu Road|Madhu; Mannar; Murunkan; Nanattan; Pesalai;
    Silavathurai|Chilavathurai; Thalaimannar|Talaimannar`,
  Vavuniya: `
    Cheddikulam|Chettikulam; Nedunkerny; Omanthai; Puliyankulam; Vavuniya`,
  Batticaloa: `
    Arayampathy|Araipattai; Batticaloa; Chenkalady|Chenkaladi; Eravur; Kalkudah; Kallar;
    Kaluwanchikudy|Kaluwanchikudi; Kattankudy|Kattankudi; Kiran; Kokkaddicholai;
    Oddamavadi|Ottamavadi; Vakarai; Valaichchenai|Valaichenai`,
  Ampara: `
    Addalaichenai; Akkaraipattu; Ampara; Central Camp; Damana; Dehiattakandiya; Hingurana;
    Irakkamam; Kalmunai; Karaitivu|Karativu; Mahaoya; Nintavur|Ninthavur; Oluvil;
    Padiyathalawa|Padiyatalawa; Pottuvil; Sainthamaruthu; Sammanthurai|Samanthurai;
    Thirukkovil|Tirukovil; Uhana`,
  Trincomalee: `
    China Bay; Kantale|Kantalai; Kinniya; Kuchchaveli; Muttur|Mutur; Nilaveli; Pulmoddai;
    Serunuwara; Seruwila; Thampalakamam|Tampalakamam; Thoppur|Toppur; Trincomalee|Trinco`,
  Kurunegala: `
    Alawwa; Ambanpola; Bingiriya; Dambadeniya; Galgamuwa; Giriulla; Hettipola; Ibbagamuwa;
    Katupotha|Katupota; Kobeigane; Kuliyapitiya; Kurunegala; Maho; Makandura; Mawathagama;
    Melsiripura; Narammala; Nikaweratiya; Pannala; Polgahawela; Polpithigama; Pothuhera;
    Ridigama|Rideegama; Udubaddawa; Wariyapola`,
  Puttalam: `
    Anamaduwa; Chilaw; Dankotuwa; Kalpitiya; Lunuwila; Madampe; Madurankuliya; Marawila;
    Mundel|Mundalama; Nattandiya; Nawagattegama; Norochcholai; Palaviya; Puttalam; Udappuwa;
    Waikkal; Wennappuwa`,
  Anuradhapura: `
    Anuradhapura|Anuradapura; Eppawala; Galenbindunuwewa; Galnewa; Habarana;
    Horowpothana|Horawpatana; Ipalogama|Ipologama; Kahatagasdigiliya; Kebithigollewa;
    Kekirawa; Madatugama; Maradankadawala; Medawachchiya; Mihintale; Nochchiyagama;
    Padaviya; Rambewa; Talawa; Thambuttegama|Tambuttegama`,
  Polonnaruwa: `
    Aralaganwila; Bakamuna; Dimbulagala; Hingurakgoda; Kaduruwela; Manampitiya;
    Medirigiriya; Minneriya; Polonnaruwa; Welikanda`,
  Badulla: `
    Badulla; Bandarawela; Diyatalawa; Ella; Girandurukotte; Haldummulla; Hali Ela;
    Haputale; Kandaketiya|Kandaketya; Koslanda; Lunugala; Mahiyanganaya|Mahiyangana;
    Meegahakivula|Meegahakiula; Passara; Uva Paranagama; Welimada`,
  Monaragala: `
    Badalkumbura; Bibile; Buttala; Kataragama; Madulla; Medagama; Monaragala|Moneragala;
    Okkampitiya; Sevanagala|Sewanagala; Siyambalanduwa; Thanamalwila; Wellawaya`,
  Ratnapura: `
    Ayagama; Balangoda; Belihuloya; Eheliyagoda; Embilipitiya; Godakawela; Kahawatta;
    Kalawana; Kiriella; Kolonna; Kuruwita; Nivitigala; Opanayaka; Pelmadulla; Rakwana;
    Ratnapura; Udawalawe; Weligepola`,
  Kegalle: `
    Aranayaka; Bulathkohupitiya; Dehiowita; Deraniyagala; Galigamuwa;
    Hemmathagama|Hemmatagama; Kegalle; Kitulgala; Kotiyakumbura; Mawanella; Rambukkana;
    Ruwanwella; Thulhiriya; Warakapola; Yatiyantota|Yatiyanthota`,
};
