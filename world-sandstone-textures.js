// Textura SANDSTONE: PNG original 3×2 preservado byte a byte; fallback síncrono
// amostra nearest-neighbor 96×64 para atlas, ícones e partículas.
import { ASSET_VERSIONS } from './asset-versions.js';
import { TILE, TILE_PX } from './world-catalog.js';

export const SANDSTONE_ATLAS_ASSET = './assets/sandstone-atlas-v1.png';
export const SANDSTONE_ATLAS_SIZE = Object.freeze({ width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
export const SANDSTONE_ATLAS_SOURCE_SIZE = Object.freeze({
    width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
});
const SANDSTONE_ATLAS_RGB_BASE64 = [
        '4r2I4r6K4MCP372N5MCM4sGO4r2I4r2J4LyI4b2J4r+J4byI47+N5MCO4L+M4L+K5LyJ4r6M4b+P4LuH4LuH476K4r2J4LyI376L47+L4L6O4L+M47+L376J',
    '3rqK4r6K4L+M4r6K4cGO4r6M37uL3ryM4r6K4byH4r6K476K47+L4MCP4byI4byI4sGM4r6K5MCO4r6K4b6I47+L5b2M47+L4r6K4b2J4LyI37qG37qD4LyI',
    '4LuH47+N4LuH4b2JzqVvz6Zw0Klyz6Zwz6hx06p00Kly1a5306p2zqVv0Kdx1K121bB72baA2reB27aC2rWA3bZ/3LeC16972rN82bJ70q12zqVt2rJ+2bF+',
    '2bJ706x11K121a5306p00ahw48GR4sGO4LyK37yG5b+O47+L4LyI4cGO4LuH4LyI4b2L376J5MOQ4LqJ4sGO4r6K5cOT4LyI37uH4r6K4byI4r6K4L6O4b2J',
    '4r2J47+N47+L5MOQ4r6M37uH37uL4sCQ4L+M4sCS4b2L4LyI4b+P4byI4L2H48CK4bmG4b2J4sGM4byI4r6K5sKO4r6M37yG4LuH4sGO472M4r+J4b2J47+L',
    '4b6G4LuH4b2L3biE37uH4LyI2reB4cCN37uH372N0ahw0Kdv0qlx0apz1q942bSA1bB72LN/2bJ72a992rWA3LmD4L2H4b2J37yG3ruF37qG37qG3biD3biE',
    '3reA2bF9z6Zw3bZ/3bZ/2rB+2bJ72rJ+2bF92bJ71ax20ahyrIZVuJBfuJBdvJRhv5djt5Fgu5NgtYxetItdt45g0Kx82riI4r6K4r2I4r2J4r6K4L+M0656',
    'zKRxyaV1y6V0w5xlt41dtY1atY1auJBdupJf1bB806t4xZtpupFdrohXsIpbyqV40656zKRwuJBduY9duJBdto5bt49esolbtYtbxJxpz6p20Kp70al21Kx4',
    'x6Nxzad2y6Nwy6NvzaVyx6Ju3ruF3rmE4byH4sGO5cOV3rqI1K970at6zqp2s4ta0Kdv0Kdx16972K972LB83LN/2rWB27OA1bF92bSA3biD4byH4b2J4b6I',
    '4b2J4b2J4b2J3rmF3biD3biE37iB16543LmD37qD37qG3LV+17J937qG27J+2rN82LB81Kt3xJpoxp5rw5tnxZ1pwphmvpRivpZjv5djxZ1pyqFrwJhkvJRh',
    'vJRjvJRjsYtevJRhwpllxZ1py6NvyqJuyqFtx6BpyaJrx55ox55oxp5rvplku5NgwZdlxp5qyqJuyaBqyaJrxp9ovJJgwJdhyJ9pxp1nyqNsyJ9pxJtnw5pm',
    'xJtlxZ1pwppnvJRhvJRgxZxmxZxoxJxoyqJuyKNsyqFrx55ow5tnw5xlupJhuZFeuZFeupJfvZNjv5dkvJRhu5Zi0qt016972bSA3LeD4LiF2LN+2rWB37qG',
    '4LuH4b2J3bmF4b2J4r2J476K5MOQ4r6K4byI4LiF3biD3LeC2rV+2bF937qG37qF37qF27aB3LeA1K103rmF2bR/2rN806p00qlzz6Zwz6hxzqZyzqdwzqZy',
    '0qlz0ahy0Kdv0KdzzaRs0Kdzy6ZvzaVxz6dzy6ZvzaRwz6Zy06t306t4zaZvzaRuz6hx0apzzaZv0ah0z6hxzqdw0KlyzqVv0apx0qt00qt00ql1zaZr0ax3',
    '0qt00qlzzqdwzaZt06x106p2zqly0apz0Kh00Kdzz6ZwyKNs0ahw0ahy0ahyzqdw0apz0Kh00Kh00Klyzqly0KdxzaZvzqdwzaZv0ah00Kdvz6hx2LB81q56',
    '27aB3LeD3LeC37qG3bmF3bmF4b2J4r6K4b2J4b2J4b2J4b2J4b2J4b2J4LiE3biE37iB27R72bB84byI4LuG37qG37qF3LeC3rqG27R93rqG3rmF2bSA0qt0',
    'zKNtzqVxzqVtzaRuzaRszqVxzKVuyqFryqFrzqdwz6dzzahx1q130Kdvz6d00apz0Kdxz6dzyqFr0apxzqdwzaVx0qt01Kt3zqNszKNrzaVxy6RtzKVuzaVx',
    '0KdvzqVv0Kdxzqdsz6hvzKVuz6ZwzaRu0qt00Kdxz6Zw0qlz0apz1K120qp206x1z6hv0ahw0Kdx0Kdx0ql10q14z6ZwzKVu06tw27R70qt006p2zaVxy6Rt',
    'zqVtzKNt0Klyzahx2bF92rN82rWA3LeC3rmF4b2J4L2H4b6I4bmF4L2H4b2J4b2J4b2J4b2J4b2J4LiE3biD37eD3biB2bJ73LeD37qG37qF37qG4bmF4byH',
    '37eD3biD3rmE3bqE2bF906py2rN82rJ/3bWC2bJ72bF92bB62K141q131q1306pyzqVtz6Rt06p01ax00aZx06p01K1206x127J+37eD37eE3biD3rqG3LeC',
    '3rmE4LyI4rqH3LeD27aC27N/2bF92bJ727J827J82bJ73LeC37eE27N/17J937eD3LeC2bF906x106hx06hz0KdxzKVuzaZt1Kl20ahy2LN/1a5317B51697',
    '37qF4LuH37eD3rV/4LqJ4byH3bqE3LeD27aB2K931q562bF92reB4LyI3bqE4b2J4b2J3rmF37eE5cOT4b2J4b2J4byH4r6K37qG3biD3biD2rN82LF63raD',
    '4L2H4LuG2rF737qF37qF3biE3rmE3biD3rmE3LeD2bF90qt03riJ3biD4LuH3rmE3biD3biD3rqG37eE3bJ93rWB27J827N/4bmG4LyM4LqJ3biE3biE3biE',
    '3rmE3bmF4r2J4rqJ476K3rqG4r6M4LyK3rmF3biE37eG4beF3rmE3rmE4LiF4LuH4byI4LiE3rmF4LuG3bqE3rmE37eD37eE27aC3rmF3biE4L2H37qF37qF',
    '4LiF3riH37eD37uH3ruF3rmF3rmF37qG47uI4LuG3rmE4LuE3rmF4beF3rmE3rmE1Ktz27aC3r2I37uH4b2L4b2J3raD3rqG37eD3bqE4b6I4byI37qG3LeC',
    '3biD2LN+3raD5MCQ4LuH4r2J4b2J3LeD4LiE4bmF5LyJ4LqJ27aC3LmD37WD3LeC2rWA1q923bmF3rqG37qG3rqG3biD3rqI4LqL3rmC4LuG3rqI37qG3rmE',
    '3rmE3raC4LyK3rmE3rmE3rmE3rmF4LyI47+P3byJ4byI37uH4b2J4b+P4b2J4L6O4byI37qG4byI3bmF3bmF4buK37uJ37uH4byI4b2J3rmF5MOQ4LqL4L+K',
    '3LuG5MCO4LqJ37qG37uH37uH4LiF4byH3rmF4byI4LuH3rmE472M4byH4LuH4L2H4b2J4b2J4b6I37mI4LuH37uH2rJ/3biD27aB1q132LN+1q574LyI3LmD',
    '3biD3biE4byH37uH3biD3biD3LV83LeC4byI4b2J5MCO4b2J4b2J4L6O48GT4LuH37qG4LyI3r2I37yG3rmE37uH27N/1q943rmE1a150Kt20Kt20ax14LuG',
    '37uH37uH37qG4LuH4byH4byI4byI4byI3biB4LyI4b2J4cGQ4byI37yG1rF81bB80al10aZxyqFry6BpzKNt1rF906550qlx0apz16973biD5cCM5L6N5L6N',
    '5L6N37qG1K96y6ZxyqNsy6Rtz6Zuz6Zuz6Zw0Kdz1q942bJ74byI4L+M4cCN3rmF4LuH372N4b2J4L+M37uH1a151a531K121a532LB82bR/3bqE3LSA3LN9',
    '1bB74b+P3biD3LmD3biD3biD3bmF3rqG4LuH3LmB3LmD4LiE4r2J4L+K4r6K4b2J4LyI376J5sSU5L6N4sGO4r6K4r6K4r6K4r6K3rqG27eD27aB2LN81q94',
    '2LB82bF916970qt0zaRszaRuzqly0q141Kt31Kt1yqNqz6hxz6hvzKdw0qty2bJ727N/3LSB17B50ahy06py1q132K952rJ+37eE3rmF3bqE3bmF2rJ/06p2',
    '06xz1a531q9416561K941a531a5316561a150ax306t337qF3LmD4LiE3rmF3biE2rN81697zaZvyaBo2bF917J91rF81697z6hxzaZt0adt0qlz1q111atx',
    '1q111q1116x11652z6ZyyaBs4LyK3biD3biE3biD3biD4LeD4LuG3biD3bqE3rmE37eD4bmF5L+L4r6K4r6K4r6K4r6K4r6K376J4r2J4r+J4LuG47+L4r6K',
    '4byI4LyI4LaE3biD3ruF1q5637qG3rmF3rmF3biE37qG3ruF2bB61ax42bB827N/3LSA3LV+27J+3LKA3LN/3bSA3LN/3bZ/3LV+27R93rmE3biE3rmF3rmE',
    '3LmD4LuG2bR/3rmE3biE3rmF3riH3rmF3rmF3rmF3rmF3rmF3rmE3bmH3rmE3rmF37mI3rmF3rmE3biE3rmE3rmE3bqE3rmF3rmF3biE3LN9zqduz6Zu0ahw',
    '3bR+27J+2rF727J83rmF3rmF3rmF3rmE3rmF37mI0ql13raC3LeC3biD3LeD3LaF4b2J4r6K37eD3biE3rmE3rmE4bmG4ryL4byI4b2J4b2L4r6K4r6K476K',
    '4byI3biD37iB4bmF4r6K4LyI3bWB3LmD37qF3rmE47+L17B33rmF3rmF3rmF3rmF3rmE3rmE3rmE3rmE3rmF4LiE3biD3bmH3rmF3biE37qG3rmF3rmF3rmF',
    '3bmF3bmF3rmF3LeC37qG3riH3rmF3rmF37qF3rmF37qG3rmF3rmE3rmF37qG3rmF3LSA3bqE3rmE3rmFwZ1r37qG3rmE37qD37qF4LiE3rmE3rmE3rmF37qG',
    '37qG3rmF3rmE3rmF3rmF3rmF3rmF3rmF3rmF3rmE3rmF3rmF3rmF37qF37qF37qF1rF827aC3LeD4LiE3biD27R94r6K4b2J4LyI3rmE4riG3biD4LqJ5cGP',
    '4b2J4b2J5LyJ37qF4byI4r6K37eD3reA3bWB3raC37eD3rmE3reA3raC4LyI4byI4byI2bR93rmF3rmF4LuG2bR/1Kt32rJ+2LN+27OA27aB3bWB2rWB3rmF',
    '3rmF3rmF3rmF3rmE3riH37qG3rmF3rmF3rmF3rmF37qG3ruF3bmF3rmF3biD3rmE37qG3riH3bmF3rmE37qF3rmE3rmE3rmE37qG37qF3bmF3rmE3bR+2LF6',
    '06x12rN82rJ+3bWB3rmE3rmF3rmF3biE2bR/3rmE3rmF3rmF3riH27R93bmF37qF3bmF3rmF3biE37qG37qF3ruF2LB83rmF3biD4bmF4b2J476K4r6K38CK',
    '37qF4buK4rqG5MCM6MSS4r6K4b2J4b2J4b2J4r2J4L+K4r6K3biE3raC3raC3bWB3raC37aA4L2H4r6K4b2J37uH37uH2rN8xZ5nxp5qwppmw55qxpxq3biE',
    '3bmF3bmF3biD3LeC3LeC2LB93rmF3LeD3bWB37eD3rqG3rmF3bmF3rmF3rmE3rmF27N/1q560KdxzKJwuJJhu5dlwp5qyKFqy6RtzKNty6Js0Kdx1a5317B5',
    '3ruF3rmF3LeD3rmF3rmF3LeC17B52bJ72LF616971K941ax22bF93rmF3ruF3rqG3rmE3ruF3LSA37qF3biD3bmF3LeC1ax41Kx41Kx41q56zqly27N/3biD',
    '27aB3biE5MCM4r6K3rmE4LyI37uH4LuH4L2H4b2J4b2J4b2L4b2J4b2J4b2J4r2J4LuG37yG3raC4LiE3LmD37aC4LuH4L+K4b2J4b2J4r2J37eE3LSA3bZ/',
    '06l3z6hx0Klyz6ZyzKdyz6Zy1Kt12a552LB83bWB3bmF4bmG4LuH3rmF3bmF3rmF3biE3rWB06t40al2uZhlxJpoupJevJRhqoRTxJxo0qt00ahyz6Zw0ad1',
    '0Kly0ahy0qlz06t30ahy06p0zqVtzqNszqZy2bB62LN+1bB83rmC3biD3rmF37qG3ruF3rmF4bmG3rmF3rmF3rmF3rmC3biD37qF3bmH1698v5ZiuZFd1a53',
    '06p206t31Kt306t33reA3bZ93biD4b2J4b2J37qG3rmE3rmE4LyK4LuH4b2J4b2J4r6K4b2J4r6K4b2J4b2J37yG3bWB3LeC4LiE27aC37qF4r6K4b6I5sSU',
    '376J37eD37uH2bSA2reB27N/zKNty6JszaRu0Kh10ql10ql10Kdv0Kdv0ql1zaZv0Kdx0Klw1q15165616972bB81q560qlz0qlz1Kl20apz0Kdv0qlz06hz',
    '0ahw0Kdz0KdxzaRu06p2z6ZwzaRwzaRuzKVszaRwz6Zw06hz0aZx06x11Kx50q140qdy1Kt1zaJr2bF917B5165406x10qt00KdxzKNvzaRu0apzzKNrzKNt',
    'zaJrzaRu0ql106p20ahy0Kly06p20qlz0Kdx0al13rV/3bZ/37uH4b2J4byI3raD3rmF37uH3ruF4r2J4b2J476K4b2J4r2J4b2J3bqE3rmF3bmF3biE3LeC',
    '3LeC4b2J4r6K4byI6MSU476K4r+J3rmE3LiE27aB2bOC17B53rmF3biE37eE3biE3biD06py0ahyz6Zy0ql10qt02a530qty1Kt31Kt11qx61ax20qlz0Kdx',
    '2bF906p00qh20KVw06xzzqVvyJ9n0qp20qt00qp22rKB37qG37qG37qF3rmE4LiH3bmF4LiF3rmE3LiG3biE2bF92rF91q151ax406p00Kdx0qlx1ax41ax2',
    '1q1306p01ap12LF60ax11a150KVu0qlx0aZx16971q561a5327iC3LeD3rmF3rmF27R93reA4b2J4b2J3rmF3rmE3LeC3ruF4b2J4byI4b2J4b2J4r2J4r2J',
    '37qF27iC3LeD3reA3rmF3biD4r2J4b2J4LyI5MCO5sKQ4r2J27R94LuG3rWB2rWB2LF61q1327R93rmF3bmF3LeD3raC37uJ3rqG3bmF06p2yaBqyaBo0ahy',
    '1Kx51a160qtyzaRu0ahy0ahw0ahy1a150aZxy6Rt1q9417J93rmE3biE3LV+3raC3bqE27N/27R93rmF3rmF3LeD3bWB2rN827N/3LSA3LV+3bmF37qG3rmE',
    '3ruF3LmD2bB827F/1q9216972K951q131ax23bR+2bF93LSB3bmF3LmD3rmE3biE3biE27aB27N/27R93bZ/2rN82reB4b2J4b2J4LuG27N/3LeC37eD3r+J',
    '4b2J3rmF4b2J4L+J4b2J37qG4rqG3rmE3LSA4L2H4b2J4b6I4b2J4b2J4cCN4r6K4r6K4b2J4r6K3bqE2rWA17J71q130Kdz37qF3LKA2bR93biD3rmF3biE',
    '3ruF37qF37qF3biE37eD3biE27OA2LF627Z/3ruF3biE3rmF3rmE3rmE3rqG3bqE3raC3LeD27N/2bJ73LeC3ruF3LSA37qG3rmF3rqG37qF3bmF3rmF3ruF',
    '37qG3biE37mI3reA3LeC3LSA27aC3rmF3rmF3riH3ruF3bqE4LiH37uH3biD3rmF3biE3biD2rWA3bWB1q943rWB3LN93LSA37uH37uH37yG37qG37eE47uK',
    '3rmF3LmD3raC3LeC4sCQ4LyI4r2J4b2J4b2J4b2J47+L3rqG37qG3biE37qF4LiF4L2H4b2J4b2J4b2J4b2J4b2J4b2J4b2J4LyI3LeD17J9yqJu1bB73bmF',
    '3biE3biE3biE3LmD2rJ/27N/3rmE3rmE3rmF3rmE3biE3rmE3bqE3bqE3rmE3rmE3rmE3rmE3rmE4LuG3rmE3rmF3rmF3bqE3rmE3rqG3rmF4bmG37qG37qG',
    '37qG3rqG3biE3rmF3rmF3rmFx6Juwp1p3rmF3rmF3biD3rmE3ruF3bWB3LSB17B317J72LN82rJ/2rJ/2rF92bF92LF62rF92LF63rqG4rqH37qG3rmF3bqE',
    '3LeD37qF37qG3rmF3biD4byI3bWB3biD27aB5MCQ37uH4b2J4LyI4b2J4b2J4r6K3biE3rmF3bWB3raC3LN737qF4b2J4byI4b2J4r2J4b2J4r6M4bmG4LuH',
    '3rmE27N/2bGA5sSU4L2H27R93biE37qF3LiE3biD2rWB3bqE3rmE3rmE3rmF2bF+3rmE3rmE3rmE3LKA3rmF37qF3rmF4bmF37qF3biE3LSA27J+3raD3raC',
    '27N/3bR827N/3bZ/3rmE3rmF37qG3rmF3rmF3riH3rmF3rmFupJf17OB3biD3rmE3rmE3rmF3rmF37qF3rmF4LiF3rmF37qG16542K971a5327N/3rmF3riJ',
    '37yG37eD1ax217J94LuH3bqE3rmE27aB37qF3rmF3biD37qF5L+L4byI4r2J4r2J4r2J4r2J4b2J4b2J4r6K4byI3biE3LeC3bqE4LuG3raC4byI4byI476K',
    '4byI3biD37eD37qG37eE37eE1654zaRs37uH3rmE3LeC2rN83biE3biD3biE3biD3biD3rmE3ruF3rmE3rmE2rJ+3rmE37qG3biD3rmE3rmE3bqE3rWB2LF6',
    '2LF62bF927aC4LiE4r2I3biE37eE3rqG37eD27R93biD27R93bqE3rmE3rmE3rmF3bqE3biD5L+L4r6K3LmDwJhk3biE3rmF3rqG3rqG3rqG3rmF3rmF3biE',
    '3rmF37qG3rmF3rmE3rmF3rmF2bWBu5djrYVR2LB84b2J3rmF3rmF3rmF3bqE3bqE3biD37qF4LuG3rmF37qG3rmE4b2J4b2J4b2J4b2J4LuH4b2J4b2J4b2J',
    '4b2J4b2J4b2J4b2J4r2J37yG4LmC4LiF2LR60Kly2rJ/2LN/4r+J2bR/3biD27aB2rWA2bR/1K121q151q151a153LeD3rmE27aB0al1tpFduY9dto5dyqJv',
    '3rmE3bqE3ruF3bqE3rmE3rmE37qF3ruF3ruD5L6N3ruF4LmC3LeD3beG27N/2rWA3LSA2rN817B51a151K963rmE3ruF3bqE3riH3bqE3biD3bmF37qG37qF',
    '3biE3raC3rmF3rmF3rmE3bqE37qF37qF3bWB3rmF3rmF3rmF3rmE4L+M5cGR3bmF3rmF3bmF3biE3rqG37yG3LeC27R93LSA1K942rN83ruF4LyI4LuH4b2J',
    '3rqG4LuH4b2J4b2J4b2J4b2J4b2J4b2J4b2J4b2J4L2H0Kt21bB806t40qp358OT3bqE3rmE3rmE3bqE4LqJ3LeC2bR/1q94zaRuzaRuzaVxw5pmq4NQrYVS',
    'r4dUxJxpzKRw2rJ+0qt0xp9ow5pkzKNr1K120qt03biE3rmF3rqG4LuH3rmF3biD3rqGyqZ2uZFgrIZZsYlVwp1oyqFryJ9pyqFpyaJryaJryqNsyqVu17B5',
    '1q151K123LeA3rqG3rqG2bR91K122rJ+165627OA3bZ/4LeD3biE3rmF3rmF3rmF3rmF3rmE3bmF3riH3ruF37mI3rmE3rmE06x106p0y6JqzKFq2LF63LSB',
    '2rWA27aB3LeC4r2J4b2J37qF2bF94LuG376J4LyI4b2J4r6K4b2J4b2J4b2J27aC17aD3biE3biD1q924sGM37eE3rmE3biE3biD3biD3rmF2rWB2rV+17B5',
    'z6Zw1Kx41K961Kx42bB827OA1q560apz0Kdx0qlz0Kdx1K1206x10qt00qt00q14zaZv1a531ax20al1xp5rtpBfuZFgxZ1p0apz0qp20Kdv0qlx1q1306hz',
    '1bB7065506p206py0ql10qlz0al10qlzzqVvzqVvzaRu1Kt11Kt106p01K120qlz06p00qt00qlzz6Zy0qt006551q561bB72K5816541Kx4zaRuzqNszqZy',
    '0al11q5616l116541q9437uJ3LSA3bWC3LeC3LeC4r2J4LyI3LSA4b2J3rmE5MOQ5MCO4sCQ4b2J4b2J3LeD3LeC4LaE3LeD27R94LuG3LeD3LmD3reA4LuG',
    '5L+L4LyI37eD3biE27N/2LN+3rqG3rmF3rmE37qG3rmF3rmF3rmF4LiF3rSC2rJ/1a160apz1q560ql10qlz1a5306t40Kh01Kt30apz1Kx41bB82bF91q13',
    '2LB92rJ/27OA3biE3LeC3biD3ruF37uH3rmE3rmF3rmF37qG3rmF3biE2rJ+2bB82bF92K5816972LN+2LB82bB81rF816972bB606x10apzzKdw0Klw06p2',
    'zaRu0Kh00qp20Kh01q131K101q152rB+3LeD3rqG2bB627aC2rWA27aC27aC3biE4LyI4b2J4b2J4b2J4r6K47+L4r2J4b2J4b2J4b2J4byI4LyI4LeD37eD',
    '1ax227aB3rmE3raC3bWB4LuH4r6K3ruF2rN82rWA2rJ+1q942LB91rF82LB81bB81rF92LB93rmE37qF3bZ/17B32rJ+3rmF3rmE3rmE3rmF3bmF3rqG3bWB',
    '3rmF3LV+3LeC27R93LeC3biE3LiE3LeD3LiE3biE37eE27N/2bJ71q94169716981rF61rF62rJ+3LmD3biE3biE3biE3LmD3rmF3rmE3biE3biD3beG3biE',
    '3bmF2bJ727aC27aC3biE3biD3ruF3ruF3rqG27qF3rmF3rmF3LeD3LeC17J91rF91K9737eD27aC3LiE3LeD4bmF4r6K4cCK4r2I3ruF4LyI4r+J4b2J4b2J',
    '4b2J4b2J4LuH3LeC3biB2bR/1Kx44LiE3rmE37qG4r6M4LyI4L2F27N/3LSA3LeD2LF62LF606t30apz0qp21Kx41Kx40qt00qty0ah006t32bF+2LF62rJ+',
    '2bF+3LSA3rmE3bqE3rmF3LSA1q5717J93LiE3biD3LeC3rqI2K582bB60ahy0ahy0apz0qt00qp20qlz0apz0qt00qp206x11Kx406x106t30apx2rJ+06x1',
    '06xz06x106x11K121rF82bJ72rWA3rmF3bqE3rmE37qG3rmE3bqC3bmF3rmF27N/2bB61a150q120q120qlz06x10qp227OA3bmF3bWB27R93LSA3LmD3biD',
    '3biE4b2J4LyI4LuG37uH4b2J4b2L4LyI37eD37eD17J71a5127aB4byI47+N4r6K37qG3biE3LeA3LV+4LuH3LiE2bF+0apz0ql106p006x10ahyz6hx0ah0',
    '06p00ahy06p00qlz1K120apz1q561K102rJ+1ap31Kt31Kt11Kt30qt01a161q150Kdv0qlz0apz06t30qt00aZxz6RvzqVv06t306x106p00ql11Kt31q56',
    '1Kt10ql106x11Kl21Kt106p006x10qt00qlz1Kx406hz06py1Kt30qlz0qp20q121a510ql11ax41Kt10qp21q151ax41q940qlz0qp20ql106p21a531q94',
    '2rJ+2rJ/2LN/3raC27aC27aB3LeD4byI37qF3LeC4b2J4buK3rmF3rmF3biD2bF91ax22rF93LeC3raD3biD37qF4L2H4LuH4bmG27N/27aC3LN/1q560apx',
    '06p00qlz06551Kx40Kly1K1206p006x11ax22bF906l31ax21Kt11ax406p01a531Kt31K121Kt106p006p01Kt10qt01Kt10qlz06x11Kp41ax20qlz2LB8',
    '1q9406p006x106p01q941q151Kt11ax20qt01K1206p21a151K1006530q140apz06x11q940al11Kx40qp20qp22bF9z6Zy0al11Kx506p01ax206t31ax2',
    'z6Zw0qlz06py1ap306p21ax22bB616542bF+3LSB27N/3raC3LeC3raC37qD27aB37eD3rd+3bZ/37eD3LV+1a5306l33raC3biB37aC3LeA37WD37eE3raC',
    '2K952LF63LSB2rJ+1q940Kt01q151Kt11Kx41K1206x11Kt306t31ax21Kt116561a531Ktz1ax20Kdx1a531a531Kt11ax206p206p01Kt10qt01K9406x1',
    '1ax20qdw1Kt11a151K121ax406xz1Kt106l31Kx41a532LB81ax216971K941q131ax21Kt11K121Kt30qlz1ax20qlx0Kh006x1zahx0qty06t30apz1Kx4',
    '0apz06t40ahy1Kt10ql10apz0qlz06p206x11Kt10qlx1ax01Kx41a151Kly16521q9417J+16542LB817B506531K122K951q941q921K12yKBs2bF+2LN+',
    '2K932rJ+2bR91q942LB816971q941a1516541ax20apz0apz5cGP4LuG47+N4b2L4ryL4r2J4L2H5cWU48KP4MCP47+L5cGP5MCO4sGO37yG48KP48GR4b2J',
    '4sCQ37yG376L4sCQ5MKU5MKS4r2J5cGP47+L4cCN5cWU4r6K4cGO48KP4b+P4cCN5cSR48CK4L+M4buK4LuG4b2J4r6M4LyI4b2J48GR48KP4L+K37yG47+N',
    '4cCN37qF37uJ4r2I4sGM4LqJ3rmF47+N4ryL4LmC376L4b2J47+L4sOU37uH37uHpoBPpX9Op4FQpX9Op4FQpYFPqYFOrIRQrYVSrIRRs4tYs4tXtIxZtIxZ',
    'sopWsopXt45ato5asItXtY1ZrIRQq4NQrYVRroZTsopWsYlVrYVSq4NQqoJRp4FQqIBPo39N37qF4sCQ5MKU3ruF3rmF4r6M48OS48CK4r6K47+N47+P47+N',
    '47+N4r6K376J4r2J4b2L4MCP47+N4sCQ5cGR376J4sCQ4r2I4byI4sCQ5MWW4byH37eD37eD48KN376L47+L4L2H4r+J47+N4b2L37qG27qH3biE3bqE4LyK',
    '4r6M4L+M5LuN4b2L5MST4r6K4byH4b+P4b2L4b2J4r2I3byJ47+L4L+K4LyK4L6O4sCQ48KP47+L4b2J37qG4r6Mp4FQpoBPpoBPqYRProRSs4tYsopXtY1a',
    'tY1Zto1Zso1YtI9auZFdwZpjv5hhvpVfvZRevJVevZRevJVet49ctIxZto5asopXu5NftoxatY1ZsopXsItXq4ZSqYNSpoBPuZFe0Kt30al24b2J4r6K1a16',
    '0q140qp506t60at80Kt30at82LB85MCO5b2M4b2J4L6O4byI4r6M3bmF069706180al40Kt30Kx606l33bmF37qG4buK47+P3rqGxJ5tyqBu0Kt34LyK4LqJ',
    '0qp3yKNvuZFewZhkx55qzad2zql1zKh00Kp5z6t50q143biE47+N4b2J4LuH3r2K4sKP3rmF3raD17OB06t4yKBtyqJvv5dkvJRhupBeupBeupJfpoBRqIJR',
    'qoJRsYlWtYtZto5at49cto5atY1avJRgt49bwJdhwZhivpVhwJlivpVfvZRevJNfwpljwpllwpljwZhito5avJNdvJVevZRet41buZBctIpYsopXsohWqIJR',
    'x6BpyJ9rwZlmv5dkvJRjupJfvZNhw5xlxJ1mxZxoxZxmxZ5nwJZkuY5ht49ezahzyaZw0Kt3vJJgupJfuZFewpllxJ1mxJ1mxZxkw5tnv5RhxZtpw5lnxJxp',
    'wppmw5towJhlv5dkvpZjwJhkyKFoyaJryqFtyqNsyJ9rzaZvzaRwy6Rtx6BpyKFqy6JsxJtnupJfxZxo06t40Kt3y6ZyyqJxvZViv5dkxJtnyqJuyqJvyaBs',
    'z6Zyy6NwzaZvx6BppH5PrIRTtIxZtIpYvZReupBevJVevZJfupFduI9bwZhiwJdhxZxmwZhiwZhiwJdhv5ZivpVhw5piwplhwpljwplju5RdvZRevpVhvpVf',
    'u5JevJNdvJNft45asopXrYVS0qt00Klyz6hx0KlyzaVx0qp2zahz0Kh1z6p10KZ00Kh0z6hxy6RtyKFqxJ1mxJ1mxJ1mw5xlxp5r0Kh10al1z6hxz6Zwzqdw',
    '0qp2yqNs0ql10qt00aZx06xzz6hx0qt00apz06x1y6Jqy6Zvzqdw0655zqVv1Kt10qp306t3z6dzzqVvzqZyz6hxz6ZwzaZv0KlyyqNsyqFrzqZy0apzzqVx',
    'z6hxzqdw0al10ahy0Kh10qlz0KVw16541K121ax2qIBNrYNTsopXuZFeupNcvZRevZZfvJVevpNewZhiwJdhupFbvZRew5pkwZhiwplhx6Bpx55oxp9mwplh',
    'xJ1mw5xjwpljupJew5lnwZpju5RdvpVfupNcu5JctIxYr4ZSzaZv0aZx0KdvzaZv0qlz0KVw0Kly06x106x106p21ax20ax10qlz0ahy0ahy06p00Kh1z6Zw',
    '0apz0Kly0ax10ax1zaZvzqVv0qlz0qt01bB8zaZvy6Zxz6Zwy6ZvzKVuzaRuzKNtz6hxzqdwzqdwyJ9p0ahy06551q560ax306p00al1y6JszaZvz6Zwzqdu',
    'z6Zyz6Rvz6hx1ax40qp206p0zKVu0Klw0Kh00qlx0Kdv0Kly0qlzzqVvzqdwz6hxqoJRrIRRtoxau5Nfv5ZivpVfuZJbtY1ZwJZkwJdfwZhiuJFaw5piwZhi',
    'wZhgxp1lyaBqyKFqxp1lwplhxJtlwpllxJtlupJeupJexJtlwJlivpdgv5RhvZRguJFasYlV2bF92LF62bF92rF727J+3bSA0qlx0aZv0Kly0qlz0Kdxzqdw',
    '1K120qt00apxzqVvzqVvz6hx0Kh0zKNt0ahy1q561ax41K961Kt11Kx417B52bJ72rN83biE2rJ+2rN82rF72rF53biE3rmF3rmF37qG37uH3rmE4LuH3biD',
    '3biE3rmE2rF90ql10apz0apzz6ZuzqVvzqVvy6Jqy6Jsy6JqzaRuzKNtyaBsyaBqx55oyaJrzKdy1a152bB627J8qIJRto5at49bvZZfuJNeuJBcvJVewZhi',
    'xJxov5ZevZZfvJNdxJtjwJdfwJlgyqFry6RtzKNtzKVuyJ9nwZhixZplxJtlxp1nw5pkuZBcuZBct49buZFevJRgs4tXrYVS3LmD37uJ37uH4LuG3biD4rqG',
    '3rmC3rmE2rF72bJ72rJ+1Kt1zaRuzqVx0ah00ahw1q131q111K122LB94LaE37aC3biD4LiE4beF4LiE4LiE3LeC37qG3rmE37eD3biE4LyK37eE37mI37eD',
    '37qF37uH3rmF4LuH4bmG37eE4b6I3LeD3rmF3LiE3LeD3rmF4r2J3rmF3rmF3rmE3rmE4LiE0qt00ahy0qlz0ah01a5316973rmF3LiG3biE3LeCr4VTto5b',
    'vpVfvpVfto9YvpVhwpljxZ5nyqFtxJ1mvZVhx55mwplhwZhgwZlewplhzKNtzKNtzKNtzKNtx55mwJdfxZ5nxJtlxJtlwpljwZpjv5hhvJRgt49cqIJRrYNT',
    '37mI3rqG3biD3biD3rmF3rmE4LuH3rmF3bWB3rmE4LuG37qG4LuH4LqJ37qG4LuH4bmG4r2J3rmE3rmE5LyJ4LeD4byH4LuH3rmF37qG3rqI37mI4LyI3LeC',
    '3ruF37qF4LqJ37uL4rqH4LyI3biD4b2J48CK4r6M4LyK4LuH37yG3biD4LyK3rmF4bmG37qF4LuG3LeD3rmF4L+M37qG4byH4bmF5r6L58GQ3rmF4LyI3LiE',
    '37qD5LyJ3bmF4LyKsYlWs4tYvJVewJliwJdfw5pmxJtnzKFqyqNqv5ZizKNrwplhwJhdyJ1mxJtjwplhwZhgxptkzKNtzKNtzKNtzaRuyaBsxp1nzqVxxZxm',
    'wppmwJliuZFdvZNht5BZr4dT3rmF3LeC17B52LN+4LuH4byI4L+K476K4byI4LiF4LyK4LuH4byH37qG4LyI37qF4b2J4b2L4r6M37eD4LuG37qF3rmF4LuH',
    '3rmE37qG4LuH37yE2rWB2bSA3biD3biD06t30q140ahwz6Zu0KZ0z6Zyz6Zw1Kx406x1z6Zwzqdu2bF93riH4LqJ3rmE3biB4r6M4b2J37uH47uK4LuG4b2N',
    '4b2J4b2J37qF3biD37qG4cCN4LuH3rmE37qD3bqEr4dTs4tXt45avpVhw5pkxJ1kwJhkwJliwJhkzqNsxp1lxJtjyqFpzaRuyaBowZhiwplhwZhgzKNty6Rt',
    'y6RtzKVuzKNtzKNtzaRuxJtjwptivpdgupJewJdhu5Rdso1YzKNr06x11Kx4z6hvzaRuzKNr06py27R73LeC37uJ2rN827N/17B32rJ+2bJ72bJ72bB62LB9',
    '2bJ71q1517B537eD3rmE2bB62bF927aB2K931Ktz1Kly0KdxzaRszKNt2rJ+2rF92rN82bF93rmF3rmF3rmE3bqE3bqE3bqE37qF37qG0ahy2K932LF637qG',
    '4byI4byI3rmE4byH37qG4LyI3rqG27aC2LF62bB61q564LmC1K12y6NvzKNtyqFrr4dUt45avJVewJliv5hhw5pkxJtlxJtjwptiwplhyqNszaRuzKNtzKNv',
    'zaRuxp1lw5pkxJtlxp1nwptkxZxoy6JuzKNtzqNuxJtjxptkwplhwJlivpVfv5Zgv5Zgto9Y3rqG3rmF3bqE3rmE3ruF3biE1Kt11q561at51Kx41a531a53',
    '1a532rB+3rmF3rmF3biE3rmF3rmE4LiE3biE1q132K1427N/3LV+1K1206p006x11Kt31ax206x13ruF37qG3rmF3rmF3rmF3rmF3rmF3bmF2rJ+3rmE3biE',
    '3rmE3rmF3biE3rmF1q940q140ql127J+27OA2LB82LB82LF60ahyzaRwzKNv0Kdv06p01a5106533rmF3biE37qGrYVSupFdupNct49cvpVhwJdfwplhxp1n',
    'x5xlzKNtyaRtzaRuzKNtzaRuzaZvyqFpwZhgxZplxZplxZxmxZxoyJ9rzKNtyJ9pw5pkw5pkwZhgwpljwZhkwZhiwZhit49b3rmF37qG3rmF3bmF37qG3rmF',
    '3rmF3rmF3rmF37aC3LSA3biE27N/3LeC3ruF3rmF3rmF2bF+17B517B52rJ/2rF927J82bJ53LN937eD3biE2rJ+27aB4bmF3rmE37eD3rmF3rmF37mI3biE',
    '3rmF3rmF3rmF4LyK3rmF3rmF3rmE3bWB3riH3rmE3rqG3rmE3biD3biE4LiE3biE3rmF3biE3rmE3biE3biE3bmF3bmF3biD3rV/27N/3rmE37qGr4VTsYlW',
    'sopXvZRewpllwpljw5pkzKNty6RtzKNtzaRuyaBszaRuzKVuyqFpxZ5nwZhixJtlxptmxp1nxp1ny6RtzKNtxZxmxJtjv5ZgwplhvZRewpljwpdkvZVhuI1a',
    '3biE3rmE3rmE3bmF3rmE3rmF3rmF3ruF4LuG4LuG37yG37qG3rmF27J827J83bZ/37qF3rmF3rmF3bmF3rmE3biD37qF4LiE3rmE3bWB3rmF3biD4LuG3ruF',
    '37qG37qG3rmF3rmF3rmE3rmF37qF3rmF3rmF37qF37qG37qF3ruF3bqE3biE3biE2bB63rmE2bF+2rJ+17J927aB3rmE3rmE37yG3biE27R92bB63LV+2rJ+',
    '3LeD3rmF3rmE3rmErIdTtIxYwZhiwJdhwJdhxJtjyqNsyqNsx51jyJ9ryqFrzKVuzKNtxZ5nxJ1mxZxkxZ1pxZxmx55oyqFry6JuzaRuyKFqxJliw5hhxZxk',
    'wJdfv5hhwpllvJJgv5hft41b3rmF4byI5MOQ48KP48KP5sKS5MOO5sWS68yd5cOT5MKS37uB3ruF37qG3rmE3rmE3rmE37qF3bmF3rmF3rmF3rmF3rmF3rmE',
    '3rmE3rmE3rmF3rmE37qG3rmE3biD3rmF37uJ5MST5cSR58WV5cSR6cWV5caX6smc5cOT4cCN3ruF4rqH37qF3rmF3rmF3bqE3bmF3bmF3reA27N/1ax41Ktz',
    '17R82baA2rWA3LeD3rmE3rmE3rmE3rmF37qF3ruFr4dUv5Zgv5ZiwpljxJ1mzKVuzKNtzKNtzaRwyqFryaJry6RtxJtjxJtlw5pkxZxmyKFqyKFqzKNty6Rt',
    'zKNvzKNtxZxmxp1nyJ9pzKNtxaBpx6Bpxp1nwpljwJlito5a5MOQ5cSR37qD37h/3rmE4r6M4sKR5MCO37qG3LiE4r2J48KP6cqc6cqc6cqb6cqc6sqb6Mmd',
    '6sqb58aT5sWS5sSU5MKS37qG5cGP3rmF5MCO4sGM5MCQ6cea58WV5cSR4r2J37eE4L2H2bSA2rJ/2LB916541bF33bR+4r2J48GR5cOT47+N37qF3ruF3bmF',
    '3rmF3rmF3rmE3rmF37qF3rmE3bmF3biD3rmF37qG47+N4cCN47+L5cSR5saX58iZuIxbvpVfv5ZgwZhiw5pkzKNrzKNtzaRuzKNtyqFtzKVuyKFqxZ5nwplj',
    'xJtlx55qyJ9px55oxp9oyqFrzKNtwplhw5pixJ1kyaRvzKNtyqNsyJ9pvZRgv5djv5Zgt45a1a151Kt117B31q561a151K96z6Zuz6Zu0KVuzqNs1K964r6K',
    '4L+M5L+L47+N5cGP58OR47+N07B606550qp21q563rmF47+P4rqG4b6I5MOQ5cOT5cGP5MKS1bB806x10ahyy6Nv0apz16562LB817B51q94065506py1ax2',
    '27J837iB5L+K48GT5cOV5cOT5L+L37mI3rmF3biD3rmE3rmF5MCO6ceZ6cma5cSR5MCM4sGO47+L4b2J4buK2rWAuJBcvpVfvpVfv5ZgxJlizaRszKNtyaJr',
    'zKNtyJ9px55ox55qxp1nw5pkxp1lyqFryqFryJ9pyKFqyaBqxZxmzaRuzaJty6Nvy6RryqFry6Jsxp1nvpVhv5Zgu5JetY1a3rmE4LiH3biD3bqE3biE3biD',
    '3biD3biD3LeC3LeD2LF61q942K951q131K121K961bB51a1506hx1ap11Kl0zqdwzqVv06t32rJ/06py1Kt11q5606p2yqFty6Js3rmE3rmE3biE3rmE37qF',
    '3biE3rmE3rmF3rmF3rmF4LuH3biD0qty0Kly3LSA27aB37uH5cSR5cOT5MSR5cSR6MSU47+N5MCM3rmF472M48CK4biC4LiE3LSA3LSBzqVt2rJ/uZBcv5Zg',
    'wJdhvpVfxZxmx55oyaBsyqFry6BryqFryJ9rxp1nx55oxZ5nx55oyJ9pyJ9px55ox55ow5pkxp1nzaJtzKNtzKNtyJ9nyqNsyqNsxp1nwJdjvJJgt45atY1Z',
    '3rmE3bWB2bF92bF917B506p02bF92bF93LSB1697169716973bWB3bWB3biD3biD37qG3riH3beG3beG3bmF3biE2LN+2bJ727N/2rJ+2bF927R94bqD37qG',
    '4LiE3rWB3rmE27J+27N/3bmF16521Ktz2bB42LF63bR+37iB3bmF3rqG4LuH3rmF3rmF1a53zqdw2bJ72rF72K952LB82bF+2bB62LF60ahyz6Rt0Kt21Kt1',
    '1Kt316543LeC3LmDs4tYvZRgwJdhvpVfwJdfx55myqNsyqNsyZ5nyJ9nxJtjxJxoxZxkyJ9pxp9ow5xlw5xlxZ5nyJ9px6Bpy6JuyqNszKNtx6BpzaRuyKFo',
    'xJ9oxZxmv5ZivpVftZBbr4pW3rmE3biD37qF3rmE3biD4b2L3ruD3ruF3rmE3biE3bmF3ruF3rqG3bmF3ruF3biE3riH27J+2rN827R93rqG3bmF2rWA3bqE',
    '3rmF4LiE3ruD3ruF3ruF3rmE3biD3rmE3rmE37qF3biD27N/37qF3biD3rmF37qF37qG3bSA3LV+3LSA3bWB37qG3bqE3rmE37qF3bWB1q561Kx41q5627N/',
    '3ruF37yG3riH3biD2bR/2bF917J927N/3biE3bqEs4tYuY9dvpdgvJRgv5ZgwZhiyJ9py6BpxJtjxptkwplhxZ5lzaZvxJtlwJhkwpljwpllwptkxZ5nxp9o',
    'zKJwy6RtyaJryKFqzKNtzaRuxZ5nw5xlvpdgt49bsYlWroZT3LeD3rmE3rmE3rmE47+N3rmF3LV+3bWB3rmF3LeD3LiE3bmF3bZ/3rmE3rmF3rmF3riH3rmE',
    '3bqE37qG3biD37qG37qG3rmF3LSA3rmE3rmE37qF37qF3rmF3rmE37qD3biD3rmE3rmE4LiF3rmE3rmF3rmE3rmF3rmF3rmF3rmF3rmF3rmF3rmE3rmF3rmF',
    '3rmF2bF+3LN/27aB3rmE3rmE3biE27N/06p016543bqE3bmF2rJ+37qG3rmF4LuGsopXtIxbtIxYvpVfvpVhw5pkyKFqyaBqyJ9nzKNrw5piyaBqyaJrw5pm',
    'wpllwZpjwZpjwplhyaFtx55oxZxmyqFrxZxmxJtlw5pkxJtlw5piw5xlu5Jev5djvpZisIhV3bqE3rmE3biD3rmE3rmE3rmF27R93biD37qG3rmE3rmE3rmE',
    '3rmF27aB3rqGy6Rt06t33rmE3rmE3rmF3biE3biD3rmF3rmF3rmF3rmFzah00qp33rmE3rmE3ruF3rmE3rmE3rmE3rmE3biD3biD27aB3rmF3rmF3rmF3beG',
    '3biD37qG37qG3rmF3rmF3rmF3rmF3rmF3biD3bqE3rmE3LN93rmE3rmE4LiF3rmE3rmE3rmF3biE37qG3biD3biEsYlWvZZfvZVhvpVfwpljyJ9rxp1nyaBq',
    'zKNtzKNtwplhw5pixptmwplhwplhwplhwpljvpVfxZpnwZpjwJdhw5pkxZxmwZhixplixJtluY9dwppmyJ9pwJdhvpdgroZT3rmE3biD3biE3bqE2LN+37qG',
    '3rmF3rmE3rmC37qF3bqE3biD3rmE3rmF3rmE17B53biD27N/3rmE3rmF3biDx59s06p23ruF3rmF3rmFyKFo17J74LiE3rmE37eD3LmD3biE27OA2bB62bB8',
    '2bJ72LB82LB82LB82bF92bF93bqE3rmE3rmE3bqE3riH3rmF3rmF3rmF3rmF3rmF3rmF3rmF3rmE3biD1rF83biE3biE3biE37eD3LiE3biD3bmFsYlVt49b',
    'vpVfwJdhyqFry6JsxZxkyJ9ny6JsyaJpy6RtwZpjxZxkw5pixJtjwpljw5pivpVfwJlgupBewZhiw5pkw5xlw5hhwZhkv5hhyaBowJdhwJdhwJdjuJBdroZT',
    '0qt0z6Zy0ahyz6hvzaRsy6Rtz6pz1a5327aB3rmE3rmE3rmE3rmE4LuG3ruF37qF3rmF3rmE3biE17J927eD3biD4LiE3bqE3rmF3rmF2K972bJ716971bB7',
    'yqFryqNsyaBqyaBsz6Zwz6Zu0aZv06t306p206t30qty0Kt00qtyy6Nvz6ZwzqNs0ahw3rqG3ruF37qG3riH3rmF3rmF3rmF3ruF3ruF37qG3rmF2rWA1a15',
    'x6JryaJryqNszKVurIdSsItXwJdhvpdgx55oy6Rtw5pkw5pkyJ9ry6JqyqJuxZ5nxZxmxJ1mw5pkw5tgw5pmw5pmwptkv5pjw5pkwZhivpVfvZRewplhzKNt',
    'y6JqwZphv5Zit49br4lYp4FQ0qty0Kly17B506t31a151q941qt2zKRwzKNt2LB81a533rmE3rmE3rmE3rmE3biD3rmF1q56zKNrzqVv1ax20Kh1y6JsyaJp',
    'yp9oy6Rt0qlz0qt00qlzzaRu0qlx0qt01q562bF+17B52bJ73raC2rWB27N/3raC27OA1q5617J93LKA2rJ+16560qlz1Kt12LB82bF93rWBzaRsz6Zw0KVu',
    '0Kdvz6Rt0KdxzKNrzqVv0Kh00al106p2zqdu1q15rIZVuI9bw5pmwpljv5hhv5hfw5piw5piw5pkwJtkxZ5lw5xlxJtnxZxmxZ5nxJtlx59rwpljw5pkwplj',
    'wplhvZRgv5ZguJBcwJdhxZxou5Jev5ZiupFdtZBcroZTp39M2rN82rJ+37eE3rmF3biE3LeC2rJ+1bB70q140Kly1Kt1zaRuz6Zy2rJ/1a160Kh0z6Rt1697',
    '1K120apz0qlz0ah0zKNt0aZx0Kdx06py1q563bWC2rJ+3bSA27J827R92bF93bWC2rJ+17J92rJ+3LSB4LiF3rmF3biE3biE3biE37qF3rmF3rmE3rmF3biE',
    '3rmE2rB+0qty0ahw1Kt11Kt11K101654161716971a532rJ+2LN/3biE2bB62bB6r4VTuZJbvZZfv5ZgwZhkwplhw5piyJ9pwpljyqNswZhixp1pxZxoyaBq',
    'y6Jqy6JqxJtlw5pkwJdhwJdjwZhivJNduZFdu5FfyJ9nwZhiupFbu5JeuJBdvJNfq4VUpoBP3biE37eE3bWB3LiE2rJ+3LeD3rmF3rmF4bmF2rJ+1bB50655',
    '1a5306x11a530qt006p01Kt11Kt10Kh01Kt106p01Kt11a531q572rWA3LeD3LN927N/27OA3LeC3LiE3biE3biE3beG3rmF37qF3rmF2rJ+37eD3rmE27J+',
    '1q942rB+2rJ+2rF72LN83rmE4beF4LiE3LSA2rN82bJ72rF73bWB3bmF37qF3rmE4LiF2bJ72bF927J+3rmF3rqGrYVStYtZt49cu5JevJNdw5pmxp1lyqNs',
    'xp1nwpdiwZhiyaBqzqZyy6Jsy6Jqwplhw5pkw5pkuJBdtYtZwZhgvZRetItXwpljx55qvZJfu5RduZFdupFdso1ZrIZVpoBP2rJ+2bF93biE3rmE3rmF3biE',
    '3bqE3ruF37eD3rqG3bmF27N/3LN/37qF3rmF3ruF3rmE3LN/2bJ72rN83LN/2rJ+2rV+3rmF2bF+2rJ/06py2bB63LmD3rmE2LN+2LN/2bF91q9406p01K12',
    '0ahw0Kdx0qtyzqdw1q1327J+2LV/3rmE3biE37eE3LSA2bF906py2bF93biD3biD3rOA1q941Kt11Ktz1a1527N/2bJ73biD3LaF3biD27N/2bR/q4NSsopX',
    'sYlWuJBcvJVevJVevpdgyJ9pwpdiv5RfwpljxZxmyKFqyKFqw5pkw5pkwpdivpVfuI9Zvpdgu5RdupJevpdgw5xlwJdjuY9dtY1au5RduZBcsYdVrYdWpoBP',
    '0qt01Kt10al227R927N/2rV+2rN83rmC3riH3rmF3bmF3rmF3rmF3rmE3rmF3rmE3rmF37qG3rmF3rmF3rmF3rmF3rmF3LeC3rWB3rqG27aB2rWB1a530qlz',
    '0qt006t30qt00Kdz0apzzqdwz6hx0al106t31a530qt00ah0z6hx06x12rJ+2K163bWB3biE4LiE4LiF3bWB27R93LSB4bmG37eE3LmD4LiF3rmE3rmE3LeC',
    '3bWC0qty06x10ahypoBPsohWsopXtI9auJBcu5Jau5JcwJdhvpZivpdgwpljwZpjwpljwpljwpljwJlivJNdvJNdvJNdu5NfupNcvZRev5ZgwJdjuZFdsopX',
    'uZBcupJft41bsYlWpYBMpX9Q06x11K120al10Kt00qlz1q561ax20Kly0Kdx06xz0qt02LN+2bF+1a150ahy06p01Kl206t30qt00qdy17J+2bF+17J91697',
    '06x106p00qty0ql11Kt31Kp40qlz06p20apz1ax20Kdx0al10ahyzqVx0apz06x106x10qp2z6Zy06p206p00apz06t306p01Kx41ax22LB82bF+2bF92K95',
    '2bJ727N/17J91a531Kt10ql11Kt31a150qlz0qlzpoBRrYVUtIxYsopXs45auI9bu5JcvJNduJBdu5NfwZhivpVfwJdhwpllvpVfvJNdvJNdvJJgvJNfsopW',
    'uo9avZRgvZVhto5bsopXtYxYu5Jes4tYr4dUqoRVpoBPpX9Q0qlz0Kh10Kly0apz0Kh01Kt106p01al40qt00Kdx0qt00al11Kx40qlz0Kdz06p01Kx41ap3',
    '06t316980apz1Kt11q560ahy06t30Kdxz6hx0ahy0qp206p20qt00qp30ah00Kdx06p00ahy06t30apz0apz0Kly06531q940apzz6hvz6Zw0qp20qlz0qlz',
    '0qlz0ql106t31Kx40Kdvz6Zw06x10ahy0ahy1a150qt006t31Kt30Kly1ax21Kx4pX9Op4FQrIRTroZTsIhVsYlWsopXsIhVsYpTto5bupFbupBeu5Bbu5Jc',
    'upNcupNcuZFdtIxYtYtZsYlWs4tYvZJdto5bsYlWr4dUsIpZsIZWqYNSpoBRpX9OpoBRpX9O0qp20al10qlz0qlz1Kt31Kt117B506py0Kly06p0zqdu1K12',
    '0Kdx0ahy06x106p20ahy06p20qlz0qp2z6dz0apz0ahy0al10ql10qlz0Kh0z6dz06p00qlz06t30al10ax30ahy0qlz0ql10qlzzqdw06x106p206p00al1',
    '1ax20qp206l306p00ahy0qp20apz0qlz1Kx406p20al106p206p00qlz0Kdx06x11Kt106p006l30qlz06x10qt0pX9OpoBPqYFQpoBPpX9OqIJRqIJTqoRT',
    'r4dUsYlYsYdVsYlWs4tXsopXto5as4tXsohWsIpZr4pWsopXr4VTsIhVr4dWp4FQp4FQp4FQpoJQpoBPqIBPpoBPpH5PpIBQ'
].join('');
const SANDSTONE_ATLAS_RGB_BYTES = Uint8Array.from(atob(SANDSTONE_ATLAS_RGB_BASE64), character => character.charCodeAt(0));
if (SANDSTONE_ATLAS_RGB_BYTES.length !== SANDSTONE_ATLAS_SIZE.width * SANDSTONE_ATLAS_SIZE.height * 3) {
    throw new Error('Fallback RGB da folha SANDSTONE tem tamanho inválido.');
}

// Cada célula 416×416 da imagem original é uma face; a cópia lógica 32×32
// mantém os mesmos pixels, reduzidos em escala 13:1 por nearest-neighbor.
export const SANDSTONE_ATLAS_FACE_CELLS = Object.freeze([
    Object.freeze({ face: '+Z', tile: TILE.SANDSTONE, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+X', tile: TILE.SANDSTONE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+Y', tile: TILE.SANDSTONE_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '-Z', tile: TILE.SANDSTONE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-X', tile: TILE.SANDSTONE_SIDE_X_NEG, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-Y', tile: TILE.SANDSTONE_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 }),
]);
export const SANDSTONE_TILE_TO_FACE = Object.freeze(Object.fromEntries(
    SANDSTONE_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
));
const FACE_BY_NAME = Object.freeze(Object.fromEntries(SANDSTONE_ATLAS_FACE_CELLS.map(cell => [cell.face, cell])));
const wrapCell = value => ((Math.trunc(value) % TILE_PX) + TILE_PX) % TILE_PX;

/** RGB opaco de um texel lógico da folha 96×64, com wrap da folha inteira. */
export function sandstoneAtlasPixel(x, y) {
    const u = ((Math.trunc(x) % SANDSTONE_ATLAS_SIZE.width) + SANDSTONE_ATLAS_SIZE.width) % SANDSTONE_ATLAS_SIZE.width;
    const v = ((Math.trunc(y) % SANDSTONE_ATLAS_SIZE.height) + SANDSTONE_ATLAS_SIZE.height) % SANDSTONE_ATLAS_SIZE.height;
    const offset = (v * SANDSTONE_ATLAS_SIZE.width + u) * 3;
    return [...SANDSTONE_ATLAS_RGB_BYTES.subarray(offset, offset + 3)];
}

/** RGB de uma face; coordenadas fora de 32×32 repetem o recorte sem retocar pixels. */
export function sandstoneFacePixel(face, x, y) {
    const cell = FACE_BY_NAME[face] ?? FACE_BY_NAME['+Z'];
    return sandstoneAtlasPixel(cell.x + wrapCell(x), cell.y + wrapCell(y));
}

// Mantém o contrato antigo usado pelo catálogo de pixels: frente +Z e topo +Y.
export function sandstonePixel(x, y, top = false) {
    return sandstoneFacePixel(top ? '+Y' : '+Z', x, y);
}

/** URL com hash do conteúdo; a tabela RGB é o fallback síncrono sem DOM. */
export function sandstoneAtlasAssetUrl(base = import.meta.url) {
    const path = SANDSTONE_ATLAS_ASSET.replace(/^\.\//, '');
    const version = ASSET_VERSIONS?.[path];
    return new URL(version ? `${SANDSTONE_ATLAS_ASSET}?v=${version}` : SANDSTONE_ATLAS_ASSET, base).href;
}

let atlasImagePromise;
/** Carregamento opcional; falha ou ausência de Image preserva o fallback. */
export function loadSandstoneAtlasImage(ImageClass = globalThis.Image) {
    if (typeof ImageClass !== 'function') return Promise.resolve(null);
    if (atlasImagePromise) return atlasImagePromise;
    atlasImagePromise = new Promise(resolve => {
        try {
            const image = new ImageClass();
            image.onload = () => resolve(image.naturalWidth === SANDSTONE_ATLAS_SOURCE_SIZE.width
                && image.naturalHeight === SANDSTONE_ATLAS_SOURCE_SIZE.height ? image : null);
            image.onerror = () => resolve(null);
            image.src = sandstoneAtlasAssetUrl();
        } catch {
            resolve(null);
        }
    });
    return atlasImagePromise;
}
