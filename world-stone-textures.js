// Textura STONE: PNG original 3×2 preservado; fallback síncrono corresponde à
// amostragem nearest-neighbor 96×64 usada pelo atlas, ícones, minérios, partículas
// e espeleotemas. O teste confere os 6.144 texels contra o centro de cada célula.
import { ASSET_VERSIONS } from './asset-versions.js';
import { TILE, TILE_PX } from './world-catalog.js';

export const STONE_ATLAS_ASSET = './assets/stone-atlas-v1.png';
export const STONE_ATLAS_SIZE = Object.freeze({ width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
// O arquivo anexado é mantido byte a byte. A engine trabalha em tiles 32×32;
// o atlas-fonte 3×2 de células 416×416 reduz 13:1 por nearest-neighbor.
export const STONE_ATLAS_SOURCE_SIZE = Object.freeze({
    width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
});
const STONE_ATLAS_RGB_BASE64 = [
    'hIuVhIuVhIuVhYyWhYyWhI2WhYyWhYyUhYyWhIuVhIuVgouUhYyWhYyWhI2WhIuVhYuXhYyWhIuVhIuVhIuVd36Id36Idn+Idn2Hd36IhYyWhIuVhYyWhYyW',
    'hIuVhYyWhIuVhIuVhIuVhIuVhIuVho2XhYyWhI2WhYyWho2XhYyWhYyWhIuVhYyWhIuVhYyWhIuVg4qUhIuVhIuVhYyWhIuVhIuVhIuVhIuVhYyWhIuVhIuV',
    'hYyWhYyWhYyWhYyWd36Idn2Hdn2HeHyHd36IeX2IhY6XhYyWhYyWhYuXd36Id36IhY6XhIuVhYyWhIuVhYyWhIuVeHyFeX2Id4CJdn2HhI2WhI2WhIuVho+Y',
    'd36Id36Id36Id36IeX2Idn2HhIuVhIuVhIuVhIuVhoyYeH+Jdn2HeX2Gho2XhI2UhIuVhIuTg4yVhYyUhYyWhYyWiIyXh42Zd36Id36Id36IeH+Jdn+IhYyW',
    'dXuHeHyHd36IeIGKhoyYho2XhYyWg4yVhIuVhIuVhYyWhIuVhIuVhYyUhY6VhYyWhYyWh46YhI2WhYuXhIuVhYyWhIuVg4yVhIuVhIuVhIuVhoqVhIuVhIuV',
    'hIuThIuVhIuVh4uWhYyWhIuVhI2Wg4mVhY6VhYyWd36IeH+Jd36IeX2Id36Idn+IhYyWhI2WhIqWhIuVdn2Hd36IhIuVh4uXg4qUhIuVhIuVhIuVdn2Hd4CJ',
    'dn6Jd36IhYyWhYyWhYyWhI2Wd36IdXyGdn2Hd36Id36Idn2Hg4mVg4yVg4qUhI2Wh46YhoyYh46YeH+Jd36Idn6JdX6Hdn2Hdn+Idn2Hd36IeX2Id36Id32J',
    'd36Ih46Yh46Yho2Xho2XhoyYiIyXhYyWhIqWhIqWhoyYd36Id36Idn+Id36Id36Iho2Xh46YiIyYiY2YeH+Jd36Id36IeH+Jd36IhIuVhIuVhYyWhI2WhIuV',
    'hYyWhIuVhYyWhIuVhoqWhI2WdXyGdn2HdHqGdn2Hd36Idn2Hho2Xho2XhYyWho2XeH+Jd36Ih5CZhIqWhYuXeX2IhY6XhYyWhIqWho2Xdn+Ig4yVeH6Kho2V',
    'hIuVhIuVh4uUhIqWhIqWhIuVhoyYeH6Kd36IhYyWhYyWhI2Wdn+Idn+Iho2Xd36Id36Idn2Hdn2Hdn2Hdn2Hdn+Gd36Ien6JhYyWhYyWh46WhoyYhYyWd36I',
    'd36IdHuFd36Iho+Yho2XhY6Xho2Xh46Who2XhoyaiIyXhIqWdnyIeH+Jh46YhY6XhIqWhoyYhYyWho2Xho2XhIqWdHqGd36Ih46Yho2XhYyWhYyWho2Xd32L',
    'd36Idn2HdHyHdn2HhIuVhIuVhIuVhY6Xdn2Hd4CJdn2Hdn2Hdn2HdXyGdn2Hho2Xho2XhYyWhYyWhI2WhYyWg4yVeH+JdnyIhYyWho2XcXeDk5eihYyWhYyW',
    'hIuVg4mVhI2WhYyUhoyYhIqWho2ViIuUgYiQhoqVhIuVhYyUhYyWho2Xd32JhYyWho2XeYCIdnyIdnyIhoyYiIyXd36Id36IhYyWhYyWhYyWhY6Xd36Idn2H',
    'dn2Hdn2HeH+JeH+Jh4uWhIuVh46YhYyWhI2WhYyWho2XhoyYdn2Hd36Id36Id4CJd32Jd36IeICLhIuVhI2Wd36IeH+JhIuVhY6XhYyWhYyWhYyWho+Yho2X',
    'ho+Yho2XhI2Wg4mVhYuXhIuVhY6XhYyWhYyWho2Xdn2Hdn+IdXyGdn2HdX6Hho+YhYuXhIqWhYyWh4uWgoyVg4qUhYyWhYyWhYyWhIuVhI2WhYyWeH+JeH6K',
    'hYyWhYyWlJujhYyWhYyWhIuVhIqWhYyWhI2WhIuVhIuVhI2WeX2JhIuTh4uUhIuVhIuVhYyWhYuXh46WeYCIhYyUeX2JeYCKhY6Xen6Hdn+Id36Id4CJd36I',
    'hIqWhYyWhYyWgouUhY6XhIuVh46Yh46YdnyIdn2Hd4CJeYKJho2Xho6ZhY6XhY2YhYuXho2XiIyXhY6XhIuVhIqWg4yVh46Yh46Yho2XdXyGdXyGdn2Hho2X',
    'hYyWhYyWh46Yh46Yho2Xho2XaG56hIqWlJujk5qik5qkkpmjhYyWhYyWh46YhoqThYyWhI2WhY6XhYyWhYyWhYyWho2XhYyWho2XhI2Wh46YTlJbj5aghIuV',
    'hYyWhYyWhYyWhYyWhYyWhYuXhI2WhYyWhYyWhY6XhYyWhIuVhYyWhIuVhI2WhIuVhIuViIyVh46Ye3+Ih4uUh4uUh4uUho2Ve36Hen6JhYyWho2VkpahgomT',
    'hI2Wen6HeYCKd36Id32JeH+JkpmhkZigkZiikZiglpqllZihlJujkpuilpqjk5qklJullZmilJijk5qiho2XhIuVhIqWho2XeH+Jd36Id36Idn2HdnyIdX6H',
    'k5qik5qilJulk5mlkZejkZiilJihiI+Zho2XhYuXhYyWhI2WiY2Zh46Yh46Yho+Yho2Xho2XhYyWho2VhYuXhIqWhI2WhI2WhYyWhYuXg4mVhYyWhYyWhI2W',
    'hYyWhIyXhYyWhYyWhYyWho2XhYyWhYyWhYyUhIuVhYuZhYyWhIuVhYyWho2XhoqVhIuVhYyWhI2WeH6KfICMeHyHhYuXhIqWe3+IjIyWiYyVh4uUhYyUho2X',
    'h46YhYyWh4uUh4uUqKy3k5eghI2WhIqWho2Xho2Xdn+Id36IaW97aXB6eoGLeoGJlZmikZiik5egkpmjlZejlJihk5egkpuiho2Xg4mVkZejkpmjkpmjhYuX',
    'hYuXho2Xkpmjk5eih46YhY6XhYuXhIuVkZejkZiikpahkJehbHN9bnJ9anF7a3J8ipCch46Yh46YbnJ9g4uWh4uXhYuXh42ZhYuXhY6Xho2XhYyWhYyWhYyW',
    'h4qZhIqWhIuVb3aAbHR/hIyXhYyWhoyYhYuXho2Xh46Yho+YhYuXa3F9bnV/bXR8dXyGd3uGg4yVhIuVd36Ig4qUhIuVhYyWd36Idn+IaG56kZWeeYCKh4uW',
    'en6HhYyWhYyWhYyUhYyUhYyUho2VhYyWlpqjlJegkZWei4uXh4uUhYyUhYyWhYyWg4yVeX+LanF7anN8a3J8aXJ7dXyGd36Ilp2llZmikpmjkZejlJihho2X',
    'ho2XhYuXho2XhYyWh46YlJihk5qikZigkJaik5qkk5qikZqhk5qikpmhkJmglJujbXR+aW97bHN9a3R7dHqGaW97bHN9bHN9a3F9bHB7a3J8a3J8bHB8anN8',
    'a3J8iI+ZhIqWhIqWkZiikpmhlJihh46YhYyWlpikkpmhlJegk5eilZmikpmhkJehaXJ7bHN9bHN9a3F9dn2HeH+JdnyIdn2HhYyWhYyUhY6Xg4mVg4qUhYyW',
    'ho2XeoGLaG95gYeVhIuVhIuVhI2UhYyWhYyWhYyWhYyUhYyUhYyUhoqVkZiglZmiho2Vh4uUhYyUjpOZk5eghI2WhIuVeH+Hdn+Id4CJaXJ7aXJ7anF7bHN9',
    'a3F9aXJ7aXF8lJulmp6nkZiglJihkpmhkpukk5qkkpiklJullZykeoGLd4CJdXyGdXuHmJ+nlpqjanB8anB8aXJ7bHN9bXN/dn+IdHyHdn2HeH+Jdn+IdnyI',
    'd36IeH+Jd36Id36Id36IeoGJa3R9anB8aG56aW97a3F9bHN9j5Oek5qikpukl5uklZykmp2mbHN9anB8bnJ9a3R9a3F9a3J8d36Idn+Idn+Idn+Idn+Idn2H',
    'hI2Wg4yViIyXhI2Wj5ihg4uWhoyYiI+Zk5qkg4yVg4yVhIuVhYyUhY6Xho2VhIqWhI2WhI6XiIyVlJmfk5eghYyShYuXhYyWhI2UhYyUhI2UhYyWd36IdX6H',
    'ho2Xho2XiI+XiI+ZiY2Yd32Jd36IdnyId36IbHN9a3R9Z3B5anF7anF5aXJ7eH+JdnyId32Jd36IdnyIeH+JeH+JdXuHdn6Jd4CJd4CJd4CJhY6Xh46Yho2X',
    'ho2XhI2WhYyWhYyWhI2Wg4mVhoyYhYyWh46Yh5CXho2Xho2Xh46Yho2Xho2Xh46Yd36Idn2Hd4CJeYCKd4CJdX6HeH+JeX+LeX+Ld4CJeHyHdn+Id36IdX2I',
    'dn+IhY6Xh5CZhYuXho2XhY6Xho2XiIyXhYuXhYyWhYyWg4mVhIqWe3+LhI2WhYyWhIuVhIuVkJmikJefkJehkpafhYyUhI2WhoyYho2Vh4uUhYyUhYyUiIyV',
    'h4uUhYySiIyVeHyHd36Id36IhYyWhYyWh4uXho2XhoyYiI+ZiZCYjJObi5Kad32Jdn+IeH+JeYCKen6Kd32JeX2Id32Jd4CJd4CJdn+IhIqWhoyYhYyWiY2Y',
    'hYuXho2XhY6XhI2WdXyGdHqGhIqWhYyWhYyWhYyWhIuVhIyXen6JeHyId36GeH6KhoyYh42Zho2XhIqWhYuXho2XhY6XhI2WdnyId36IdXyGd32Jen6Jen6J',
    'enyIio2Wh4uWhIqWhIuThYyWho2Xg4mVhYyWhIuVhIqWhYyWkJmihIuVhIqWhIqWhIuVd4CJhY6XhIqWhIuVho2VhIqWg4qUkJefkJefkJehlpqjhYyWhYyW',
    'h4mVhYyWiIyVlZmilZihlZihlZmkg4qUh4mVd36Id36Idn2HhYyWhYyWhYyWcnqFdXyGeH+Jk5eghIqWhIqWhIuVipGbhYyWhIqWhYyWd36Iho+YhIyXd36I',
    'hIuVhYuXiIqWhIuVhY6Xho2Xho+YdnyId36Id36Id4CJd36IhYyWhIuVhIuVhYyWho2Xho2Xh4uXhYyWhYyWhI2WeH+Jd4CJd36IdnyIhY6XhI2WhYyWhYyW',
    'hoyYhI2WhYyWhYyWho2Xho2Xho2Xho2VhYyWd36IhIuVhI2WhYyWg4mXhYyWho2XhYyWhYyWhYuXho2XhoyYhoyYhIuVdn2Hho2XhIuVhYyWhIuVhYyWhYyW',
    'lJihkpafkpahhIuVhYyWi46Xh46WfH+Ih4uUlJeglJihlpqjlpmgh4uUh4uUiYuXeH+HeYCIhYyWhYyWhYyWhYuXhIqYhYuXhYyWh4uWhI2Who2XhYyWhYyW',
    'hYyWhIqWho+Yho+Yho2Xd36Id36Id36IeH+JeH6KhoyYho2XdnyIeH+Jdn2Hdn2HfoWPfoWPho2XhIuVhYuXhYyWk5qihIqWhI2WhYyWh4uUhIqWhIuVhYyW',
    'hY6Xho+YhI2WhYyWhYuXhIuVhYyWhYyWhYyWhI2WhYyWh46Yh46Who2Vh46Yh46YgomTg4mVg4qUkZmkhYyWhYyWhYyWho2XiI+Zho2Xho2XhYyWhYyWhY6X',
    'hIuVhoqWg4mVhIuVhIuVhI2Wj5ifhYyWhYuXhYyUho2Ve3+IeYCIho2Xh46WlZihk5eik5iehoqTiY2WiIyVh4uUdH2EdnyIdXyGdXyGdn2FdXyGhYyWhYyW',
    'hYyWho2XhYyWho2XdnyIdn2Hh46Yho+YhY6Vd36Id36Id36Ih4uWhY6Xho2XhYyWhY6XhYyWho2Xh46YhIuVhYyWhYyWho2XhYyWhYyWhIuVg4mVhI2Wg4yV',
    'hYyWhIqWR0tUdX2Ik5qikZigk5qikZqhkZigkJehhYyWho2XUVVehoqVhI2WhY6Xh46Yh5CZiIyYkJmgk5egk5mlkpmfkZigkJefkZqhhYyWhIuVhYyWhIuV',
    'hYyWho+YeYKLho2XhY6Xho2XhYyWkZiig4yThI2Wg4yVhY6XhYuXhIqWeoGLd36GhI2UhI2We3+IeYCIiY2Who2XeX2Gh4uWd36GeH+HeH+Hen6Hho2ViIyV',
    'dn2Hdn2Hdn2Hdn2Hdn2Hdn2HdnyIeH+Jd36IhI2WhIyXhYyWho2XhYyWhYyWhYyUhIqWhYyWhYyWhYyWhYyWhYuXhIqWhYuXhYuXhYyWhI2WhYuXho2XdnyI',
    'd36IdX6Hb3WBb3iBho2Xho2XhYyWhYyWhoyYk5eghI2WhYuXhYuXg4qUh4uXho2Xho2XhI2WhYuXho2XhYuXhYyUg4yVho2XlZiflZmikJehhYyWhIqWho2V',
    'h46WhIqWhIuVhYyWd36IhYyWhIqWdX6HeYCKeH+HhYyWhYyWkZiikJehhI2WhIuVhIuVhYuXhYyWeH6KeH+JhYyWho2VhYuXh4uWh4qThYyWh4uUhYyUiIqW',
    'eX2GenyIdHqGhYyWho2ViIyXdXyGdn2HdXyGdX6HdXyGdn2Hho2XhYyWhIuVhIqWho2Xh4uWhYuXhYyWhYyWhYuXhYuXhYyWhYyWhIqWhYyWhYyWhIqWg4mV',
    'hYyWc3qEUlZfcnmDhIqWhoqWhIuVhI2Wb3aAcHaCb3aAbnSAg4mVhYyWho2XhYyWhIuVh4uXhIuVhYyWho2XhYyWhYyWhYyWhIqWkZiihYyWho2Vho2VhYyW',
    'iZCah5CXho2Xdn2HdX2Id36IhYyWh46Yd36Idn2Hd36IdXuHhYuXhY6XhIuVhYyWhYyWho2Xg4yVkZiihIuVhYyWhYyWen6KeH+JeH+Jen6HhIuTfYSOfYSM',
    'g4qUhYyWhYyUhIuThYyWhYyWhYyUhYmSen6HiIyVeoGLf4OMhYyWhYyWhIqWhIqWhYyWhYyWfIONhYyWhIqWdH2GdH2Gdn2HhIqWhYyWhIuViI+ZiI+ZiJGa',
    'iJGaiI+ZT1FdVFdgT1NcTlJbUVNgXWFtiIyXhYyWho2XhYyWhIuVhYyWeH+Jd36IaXB6aG95bXF8a3R9aHF6am56anB8aG95a296anF7d32Jd32JiIyYhoyY',
    'ho2XhYuXhY6XhYyWh46YkJijanF7aG95bXR+hYyWh46Yg4yVho2XhYuXdn2Hdn2Hdn2Hd36Iho2VhYyWhoqVhIqWhIuVg4yVhYyWhIuVhYyWhYyWhYyWh46Y',
    'eH+JeH+JeH+JhIuVeH6KeH+JhYyUhYyWhYyUhYyUho2VhYyUho2Vh4uUh4uUho2VeH6KeH+Hho2VhYuZkpukkpmjk5qkk5qkhIqWg4yVhYyWho2XhYyWho2X',
    'hYyWhYyWhYyWiZCaipGbiZKbi4+aiZCalp2lkpylho+Yho2Xho2XhoyYdX2Id4CJhI2WhY6XhI2WhIuVdnyId36Idn+Idn+Id4CJeH+Jd36Id36Id4CJdn2H',
    'eH+Jdn2HdX6HdnyKdn2HeIGKbHN9aXN8aG56aHF6anB8bXR+iZCadn+IdHyHdHyHen6Jd3+KeH+Jd36Idn+Idn2Hdn6Jd36IhIqWkJmikJmihYyWhIuVhI2W',
    'hYuXhIqWhYyWhY6XkpukhYyWeH+JdnyIeH+JeIGKd4CJeIGKe3+IeH+HhYyUhYyUhIuThI2Uho2Vh4uUiIyVhYyWd4CHeH+Hdn2HdX2Id36Id4CJg4qUkZig',
    'kJmikZqjkZqjlJulhYyWhIuVho2XhY6XhY6XhI2WhIqWho2XhYyWho+YiIyXho2Xd3+KeoGLho+Yho2XhI2Wg4yVhIyXho2XeoGLd36IhYyWhI2WhY6XhI2W',
    'hY6XdX6Hd36Id36IeH+JeH+Jd36Id36Id32Ja3J8a3R9anN8a3J8dn+IdH2GdnyIdn+IeYCKeH+Jd4CJdn2Hdn6Jd36Ih42Zho2XhYyWhI2WhYyWho2XhIqW',
    'hI2WkZqjkJehkZiigouUhYyWhYyWhI2WeH+Jho2XhI2WhIuVhIqYg4qUeH+JeYCKeIGKiI+XeYCKe36HhYyUho2VhYyUg4yTh4uWiIyVio2WhYyWeH+Hen6H',
    'hYyWho2Xd32JdXyGdn2HdX6HkpukkpmjkpmjkZiikJehkpmjhYyWkpikkZiij5agkJaihYyWhYyWho2XhYyWh4uWh46YhI2UhIuVhYyWdn2HeH+JeX+Ld32J',
    'hYuXhYuXhIqWhIuVhIuVhIuVhYuXhYuXhYyWhYyWhIuVh46Yd4CJeYCKeH+JeH+JdXuHdn2FdXuHdnyIdn2Hd32Jd4CJd36Id36Id4CJiY2Yho2XhYyWhYyW',
    'ho2XhY6XhYyWhYuXhYuXhIuVkJmikZiikJehkJaihYuXhYyWhIuVbHV+hIuVhYuXho2XhIuVhIuVg4mVhIqWeH+HeH+JhYyUhYyUhYyUho2Vg4yThIuThYuX',
    'h4uUiIyVioyYiY6Ud36Id36IhYyWhYyWhI2WhYyWho2XhYyWdXyGdnqFcnqFc3mFdHuFeH+HkJefkpikkpmjk5qilJijk5qkho+YhYuXho2XhoyYeH+Jd32J',
    'd32Jd32JhYuXho2XhYyWhYyWho2XhYyWhYyWhIqWg4mVhYyWg4mVhYyWh4uWhYyWhYyWho2XhoyahYyWhYyWho2XcXqDcniEdn2HdXuHeH6KhIuVhYyWhYyW',
    'hY6XhIuVhYyWho2Xho2Xho2XhIqWhIqWhYuXiIyXhYyWhYyWkZiikJehkJehkJaihYyWhYyWho2XkZiig4mVhIqWh4uWhYyWhI2WhIuVhIqWg4qUhIuVhYyW',
    'hYyUhYyUhYyUhYyUlJeghoqVhI2UeX2Gd36Id36Id36Id36IhIqWhYyWhIuVhYyWhIuVhYyWhYyWhI2Who+Yho+Wk5eikJaik5egkZigkZqjlJulkpukk5qi',
    'kZqjk5qih46Yho2XhI2WhY6Xho+Yho2XdXuHdn2HdXyGhI2WhIuVhYyWhYyWhYyWhI2Who2XUllfUFRdhIuVhYyWho2Xio6Zho2XhY6Xho2XhIuVhYyWg4qU',
    'hYyWho2XhYyWhYyWhIqWhYyWhIqWc3qEho2XhI2WhYyWhYyWho2XhYyWhIuVhYyWd4CJeYCKg4qUgoiUg4qUkpmjhYyWho+YhYyWhYyWj5aghYyWhYyWhYyW',
    'hIuVg4yVhYyWhIuVhYyUhYyWhYyUhYyUhYyUpay0hYyWhYyUhI2UhYyUh46We36Hh4uUhIuVkZiikZiihY6XhI2WhYyWhYyWkpuiho2XhY2Yho2XhYuXhYuX',
    'ho2XhY6Xho6ZkJmikZigkpmhkpmhkpmhk5qikpmfkJmig4yVhYyWh46Yho2Xho2Xho+Yh4uWhI2WhI2WhYyWhYyWhY6Vho+YlZmiU1diipGZh4uWho2XhIuV',
    'g4yVhYyUhY6XhIuVhIuVg4yVho2Xho2XhYyWhYyWho2XhYyWhoqVhIyXh4uWhYyWhYyWhI2WhIuVhYyWh46WhI2UeIGKeoGLeYCIfYGMhYyWhY6XhI2WhIqW',
    'hI2WhYyWhY6Xho+Yho2XhY6XhIuVho2XhYyWhYuXgYiQh4uUhIuViIuUhYyUhI2UhYyUhYyUhI2UhYyUhYyUhYyWhYyWhYyUkJehkZqjkZiikZiikZiikZig',
    'hI2WhYuZhI2WhY6XhY6XhoyYhY6Xho2Xho2XhY6XiI+Zho2XhY6XhY6XhYuXhoyYh42ZkpmjkJaij5eilJujkpmjkpukkpikdn+Id36Ien6JeYCKhI2WhIqW',
    'hYyWho2XhoyYdn2HgoqVhI2Who2Xho2XhYyWhIuVhIqWg4yVhIuVhYuXhYyUhI2WUlZhd36Iho+YhYyWhYuXhYuXhYyWhoyYeH+JdnyIdn+Id36IeoGLeYCK',
    'eoGLeoGLhYyWhIqWkZiglJulhYyWhYyWhI2WhI2Wen6Jd32Jg4qUhIuVhYyWhYyUhIeQh4uUhI2Wh4uUhYyUh4mVhIuVhIuVhI2UhYyWhYuZhYyWhYyWhYyW',
    'dX2IdnyIlZykk5qkkZiikJaikJaikJmikJefk5qihYyWho+Yho2Xho2Xho2Xho2Xho2Xh46YlJihkZiikJaikZiihY6XeH+JeH+JeH6KaW97bHN9dnyId32L',
    'dX6Hdn2Fd36Id36IdXyGdXuHhIuVho2XhI2UhYyWho2XjJCbbXN/anN8hIqWhYyWhY6XhY2YhIqWhoyYhYyWhYyWk5qihY6XhoyYh4uWho2XiY2YdX6HdXuH',
    'dnyIbHN9d36Id36IeH+JeYCKfIWOfIONkZiik5egkZiikJSghYyWho2XeYCIeH+JeX2JfICLe4CGgoqVg4mXg4qUhYyWhoqViIuUhYyWiY2We3+Ien6Hh4uW',
    'o6q0pq21iY2WhYyWdn+IeH+JeIGKeH+HaW97Z296aW97aW97aG56aG95anF7k5qklpqjkZqjkJmikpmjlJujeYCKd32JZ215anF7d36IdXuHeH6KaHF6aG56',
    'aW97bHN9bHN9d36Id36Id32Jdn2HeH+JdXuHdnyId36IdXyGdn2Hdn2Hdn+Id36Id36IdnyKdnyIeH+Jd36Id4CJeH+Jdn2HeH6KeH+Jdn2FdnyKdnyIdnyK',
    'dXyGdn2Hd36Id36Idn2HdX2IdnyIdnyIdn2Hd36Ih46YhYuXhYyWg4mVg4qUk5mlkZiig4qUhYyWhYuXhIuVg4uYeH+Jh46Yho2XhYyWh4uWho2XhYuXhYyU',
    'hIuVhYuXcnZ/eH+Jd36IiY2WoaiyhYmUiY2WeX2Id36IeX2Idn+IdX6Hd36IeX2Id36IdXuHaXJ7bXR+e4GNbHN9aXJ7dXuHeH+Jd36IdH2GdX2IeYCKbHJ+',
    'a3R7anN8anN8anN8d4CJd4CJd32Jd32Jdn+Id36Id36Idn+IeH+JhIyXhYyWhY6Xho2Xdn2Hd36Id36Id36Id36IeX2Idn+IeIGKd36Id36IdnyIa3J8a3J8',
    'aXJ7a3R9eH+JeH+Jd36IdnyId4CJd4CJd4CJdX6Hdn2Hd32JhoyYhoyYho+Yho+YhYyWhIuVdXyGhY6XhYuXhI2WhYyWhY6XhYyWhIqWeYCKh46YhIuVhY6X',
    'hI2Uho2Xk5qilJihhI2WhI2WhYyWb3Z+h4uWeX2IiIyViIuUh46WiIyVh4uWd32Jd36Id36IgoiUhYyWhI2WhYyWhY6XhY6Xdn+IeHyHdXuHdXyGdnyIeYCK',
    'd36IeH+JaXJ7aHJ7a3J8d36GdnyIdn+IdXyGdX6Hdn+Idn6JdnyIeX2Jdn+IhIuVhYyWhIuVhI2Who2XhYyWhYyWhIuVgouUh46YhYyWhY6XhI2Who2Xh46Y',
    'dn2Hd36Id36IeYCKdn+Idn2Hd36Ia3F9anN8bXR+bHN9bXR+bHN9hYyWhIuVhIuVhIuVhYyWhIuVhIuVhYyWhIqWhYyWhIqWd36IeH+JhYyWhIqWhI2WhI2W',
    'kJeheYCKg4yVhYyWhI2WhIuVkpahkJehkpmjiY2WhYyWh4uWhYyWhYuXiY2Wh4uWhYyWho2XhI2WhYyWeH+JeX2IeYCKhI2WhYyWhYyWdn2HhYyWhYyWhYyW',
    'hYyWhYyWho2XhIyXdn2HanF7anF7aXB6d36IdnyIdn2HdnyIdn2Hdn+IhIuVh4uWd36Idn2Hdn2HdXyGhI2WhI2Wh4uXhIqWhIuVhYyWho+YhI2WhYuXho2X',
    'VFhjhIqWhI2WhY6XhYuXhYyWhIuVhIqWiIyXiY2Ydn2Hdn2HdHqGdHqGdnyIhYyWhIuVhIuVhoqVg4mVgoiUhIuVhYyWhYyWho2XhYyWhYyWhIuVhIqWho2X',
    'dXyGdn2Hdn+IhYyWhYuXho2XhIuVho2XhYyWhY6XhYyUhIuVlpmih46YiIqWh4uWeH+Je32JhYyWhIqWeH+HhYyWhYyWhIuVhIuVhYuXd32Jho2Vho2VeH+J',
    'dnyIdnyIdnyIdH2GgoqVhYyWd36Id36IhYuXhYyWhYyWg4yVhIuVhIqWhoyYhYyWho2XhIuVhYyWhIuVhIuVhIuVhIuVhYyWho2Xh46Yg4uWdHqGeX2Jd4CJ',
    'eH+Jd36Id36IdnyIeX2IdHuFd36Id36IdnyId36IhIqWhYuXhYyWho2XhIuVhoqVhIuVg4qUhIuVg4mVhIuVhYyWhYyWhIuVd32Ld32JeYCKdXuHhIuVhIqW',
    'dXuHdnyKdXyGdn2Hd3+Kd36IhIqWhIuVhIqWhYuXho2XhYyWhYyWhIuVho2XhIuVhYyWh4mVh4uUh4uUd36IdnyIenyIi4+YhYyWhYyWhY6XhYyWeH6Ken6H',
    'eH+Jd36Ig4mVhoyYdn+IeIGKdn2Hd36Idn2HdX6HdnyIdX2Iho2Xho2XhYyWhI2WhYyWhIqWhIqWhIuVhIuThYyWhIuVhYyWhIqWhIuVhIuVhoyYeH+JeIGK',
    'd36Id36Id36Id36Gdn2Hd36IeH+HdX6Hd32JdnyIdn2Hdn2Hd4CJd36Id36Id36Id36IdnyIho2XhIuVhIuVhIuVhIuVg4qUhIuVhYyWhIuVhIuVhIuVhIqW',
    'hIuVho2Xg4qUdn2Hdn2HdnyIdXyGeH6Kd36Idn+Id36Id36Ig4yVhIuVhYyWhYyWhY6Xho+YhYyWhIuVhYyWhYyWhYyUhYyUdn2FeH+JeX+Ldn2Hho2Xh4uU',
    'h4uUhY6XhI2WgouUd3+KeH+JenyIen6Jd36IeYCKd36Idn+Id36IeH+Jd36Idn2HeHyHdn2Hdn+Idn+Ih4uWhYyWhYyWhYuXhYyWhIyXhY6Xg4yVhI2WhIuV',
    'hYyWhIuVhIuVg4yVg4mXdX6Hdn2Hd36IeX2Id36IeH6Kd36IdX6HdnyIdn2Hd4CJdn2HdX6Hd36Id36IeH+Jd36Id36IhYyWhIuVhIuVhYuXhYyWhIuVg4yV',
    'hIuVg4yVhIuVhIuVhIuVhIuVhYyWdn2Hdn2HdX6HdXuHdXyGeX2IeH+Jd36Id36IeH+Jd36Id36Id36Id36Id36IhI2WhY6XhYyWhYyWeX2Ien6JeYCKeYCK',
    'dn+IeIGKeH+JeH6Kd4CJd4CJd4CJh4uUhYyWhI2Wg4qUeH+Jd36Idn+Id36Id36Id36Idn+Idn+Id36IdnyIdH2Gc3qEdHuDdXyGd32JeH6KhIuVhIuVh4uW',
    'eH+JeIGKhYuXhYyWhIuVhIqWhIuVhIuVhYyWg4qUg4qUhYyWhoqVh46YhI2Who+Yh42ZeHyIdXyGdXyGd36Id4CJd4CHdHuFdn2HdXyGhI2WhoqViIyXhIuV',
    'g4mXhIuVg4qUhIuVhIuVhYyWhYyWhIuVhIuVhIuThIuVhYuXhY6XhI2WhYuXhYuXhYyWdH2Gd36IeX2IeX2Id36Idn2Hd36Id36Idn+Id36Idn2HhYuXhIyX',
    'ho2Xho2XeX2Ie3+KeH+Jen6KhY6XiIyViIyViIyVeXuHen6Hen6HeH6Ken6HhIuTiIyYh42beoGLd36Id36Id36Id36Id36IhYuXhIqWhIuVhIuVeHyHdnyI',
    'dXyGhoyYhoyYhYuXho2XhIqWhYyWhYyWhIqYhYyWhYyWh4uWdn2HdXuHdH2GdXuHdn2Hdn2Hdn2Hd36IhIyXhoyYhYuXho2XhYuXhYyWhYyWh46Yho2XhYyW',
    'hYyWhIyXhYyWhI2WhIqWhIqWhYuXdn6Jdn2Hdn2HdXyGdHqGd3uGdXyGdn2Hd36Id3uGdXuJdn2Hd36IhIqWhYyWhYyWhI2Who2XhYyWhYuXhIqWd36Id36I',
    'eH+Jd36IeH+Jh46YhIqWdn+IeH6KhYyWho+Yho2Xh4uXhIyXhYyWen6HenyIiYyVen2GeX2IeXyFdn2HiIyVhY6XeYCKe32JhYyUh4uWeH+Jd36Id36Id4CJ',
    'hIuVhIuVhIuVhIuVhYyWhYyWho2Xg4mVhIuVhYyWhYyWho2XhoyYh4uXhIuVeH+Jen6Jdn2HhYyWhIqWh46YhYyWhYyWhY6Xho2Xho2Xho2XiIyYhYyWhYuX',
    'hYyWh46YhYyWhIqWhIuVhIuVhYyWho2Ve3+Ld36Id32JeH+Jd36Id36Idn2Hdn+IdXyGdXyGdXuHhoyYhI2WhIyXiI+Zdn2Hd36Id32JdHqGeH6Kd36Id36I',
    'hYyUhYyWhIuVgoyVd36Id36IdX6Hd36IiIyXhYyWhYyWhYyWeH+JhYyWhYyWhI2WhIqWho2XhoqTe3+IfH6KiIqWeHyFeXuHeXyFiY2Who2XhIuViY2YhIqW',
    'hoqVhYyUd36Id36IeX2Id36IhI2WhIuVhIuVgoiUhoyYhYyWhI2WhYyWhI2Wd36Idn+Idn2Hd36Id36IhI2WhI2WhYyWho2XhYyWhYyWgYeTkpahhIuVhI2W',
    'ho2XhYuXh46Yho2Xho2Xh46YanN8anF7anF7anF7aXB6anJ9a3J8a3J8eH+Jdn2HeH+Jd36IeIGKeH+JhI2WhYuXhYyWhYyWhYyWg4mVdX6HeH+JenyId32J',
    'eIGKdn+Idn2HdnyIdX6Hdn2HanB8bHN9a3R9a3R9b3iBcXiCeYCIhI2WhIuVhYyWhYyWhY6XhYyWho2Xg4qUkZigk5eghI2WfoWPhYyUiY2YiYyTeX2Gd36I',
    'en6HeoGLeH+JhYuXhYyUhYyWhI2WdX6Hen6Jd4CJd4CJd36IdHuFdHuFdn2Hdn2HdXuHdXyGdH2GhYyWhYyWg4yVhYyWhYyWhYyWho2XhIuVhIuVgouUg4yV',
    'hYyWh5CZk5qkj5ihj5eilp2nl56olZymZ3B5aXJ7Z298aXB6aW97a3J8anF7aXB6a3J8anJ9anF7aXF8cniEho2Xho2XhY6XhYyWeYKJeH+Jdn2Hd36Idn2H',
    'dXyGdX6Hho2VhYyWho2XhYyWhI2Wdn+IdXyGdn2Hdn2Hdn6Jc3uGdn+Id4CJdn2HcHaCdnyIho2Xh46Who2XdnyIhYyWhYyWh4uWh46Yk5egkJedlJmfh4yS',
    'gIOMhYyUh4uWe3+Ien6Hen6He3+Ic3eCeH+JhYyWiY2Yho2XhYyUhI2WeH6KeHyId36Ien6JhYyWhYyWhYyWhIuVhYuXhYyWhYyWhYyWhIqWkpmjkpmjkZii',
    'Zm94Z254aG95anF7aXB6aG95aHB7aHF6aXB6aG58aGx4aXB6anF7bHN9eH+Jd36IdXyGdXuHhYyWhY6Xho2Xh46YhI2WhoyYhYuXhoyYhY6Xho2Xho2XhYyW',
    'ho2XhYyWhIuVho2Xho2Xh46Yho2XhYyWhYyWhYyWhYyWhYyWhYuXho2XhYuXhYyWhYyWhYyWho2XhYyWg4yVhYyWiY2YhYyWhIuVeH+JeYCKc3mFd32JhoqV',
    'hI2Who2XkZigkpafhIqWhoqVhY6XhIuVhIiRgYWQeX2Gen6JeX2Je32Jen6HeX2Gd4CJhYyWg4qUhYyWh46Yh4uWho2Xe3+Kd36Id32JkpmjkpmhkZejlJij',
    'k5qkkpmjkJaid3+KanN8bHN9a3J8d36IeXuHdn2HanB8bHV+en6Jd32JeX2JdXuHdX6HeH+HdXuHdXuHdn2Hdn2HhoqWhYyWhIuVhYyWho2XhYuXhIuVhIuV',
    'hYyWho2XhY6XhYyWhYyWhYyWhYuXhYyWh4uWhYyWd36IdnyId3qJdX6HdXyGdXyGdXyGlJujk5qkk5eihIqWhYyWhYyWhYyWhoqWhYyWhIqWhIuVhYyWiIyX',
    'hYyWdXuHeHyIcXiCho2XhIuVhIuVho2XkZWgkpafiIyYhYuXhIuVh4uUhYyUhIuVh4qTen2GfX2Je32Jdn2Hen6HenyIhYyUhYyWhYyWhYyWho2XiIyVe4KM',
    'anF7anB8a3J8a3J6a3J8anN8anN8a3J8bHN9bHN9dnyIdX6Hdn2HdnyIen6Hho2XhIqWhIqWen6Kd4CJeH+Jdn2HhIuVhIuVg4qUhIuVhIuVhYyWhY6XhYyU',
    'hI2WhI2WhIqWhYyWeH+Jdn+Id4CJd36Ih46YhYuXh4uWhIuVhI2WhYyWhI2WhYyWhY6XhYyWhYyWhIuVhoqVhoqVho2XbHN9bHB8kJeflJujk5qikZiiaXF8',
    'anB8bnJ9eH+JeYCKgouUhIqWd36Idn6JdX6HdnyIdn+IhIuVhIqWhYyWhIuThYyWiIuUhYyUh4uUh4uUh4uUhIuVhIuVhYyWhomSd36Ien2Gen6HhIiTen6H',
    'hI2WhI2WhYyWfIONfoKNe4KMa3J8anF7a3J8aHF6aXB6aXB6aXB6dHyHdH2GeH6Kd36Id36IhYyWhYyWhI2WhI2WiY2YhYuXhYyWhYyWho2XhYyWg4yThY6X',
    'ho2XhIuVhIuVg4uWg4qUhI2WdH2GeX2IdnyIdH6HhI2WhYyWh46Yho2XhYyWh46YeH+Jdn2HdX6HdX6HeX2IdXuHhYyWhI2WhYyWhYyWg4yVhIuVhYyWhIuV',
    'd4CJaXB4YmZxX2NuY2dwd36IdX6HdH2GhY6XhYyWhY6Xd32Jd36Id36IfYSOfIONd4CJgouUiIyXh46YhYyWhI2WhI2UhYyUhIuTh4uUh4uUh4uUh4uUhYyU',
    'hoqTg4yTe3+Ie3+IenyIeX2Ih46YhYyWio6XhYyWfoKLfIOLh46Yhoyadn2Hdn2Hdn2Hdn2Hh5CZho2XhYyWho2XhYyUhYyWhYyWhYyWhYyWeX2Id32JiIyY',
    'iIyYho2Xh46YiI+XeIGKeHyHdn2Hd36Id36IhIuVhIuVhIuVhYuXhYyWhYuXho2XhYyWhYuXh42ZlZymlJujkpukhY6XhY6XhYyWhI2WhYuXhYyWhYyWhI2W',
    'hYyWhYuXhYyWhYyWhYyWhoqVg4yVhIuVho2XhYyWiIyXhY6XhoyYhI2Who2XhYyWhYyWd36Id36Id36Id4CJd36Ig4qUhIqWhYyWh46Ydn+IeH+JhIqWeX2J',
    'eX2JhYyUh4uUh4uUh4uUh4uUen6KfICJe3+IgYqTen6HeYCKho2XhYyWeHyHen6HfIOLfoKLhYyWhIqWho2XhYyWho2XhIqWho2XhYyWhIqWhIqWeH+JeH6K',
    'e3+Ie32Jd32Jd36IiY2YeH6KfYaPfICMdnyIdnyId36IeH+Jho2XhI2WhIuTg4qUhoqViY2Yho2XhYyWho2XhYyWho2Xh4uXl5umlp2nk5qihYuXho2XhYyW',
    'hYyWhIqWgomTj5Whho2XhYuXhIqWhIqWhIuVhYyWhYyWhIuVhIuVhIqWg4mVhIuTh4uWhYyWhYyWhYyWhIqWhIyZhIqWd36Id32Jdn2Hg4mVhoqVhIuVhIqW',
    'hI2Who2XeX2Gd36Ien6Je3+IeX2GhI2UhYyUeHyFhYmViYuXio2WeX2IeH+HiIuUh4uUe32JenyIeX2GeXuHeX2Ge4KKfoKLhYyWhI2WhYuXhI2WhY6XhIqW',
    'cnuEd32Jd36IdnyIdn2HhI2Who2XhYyWhoyYhY6XhYuXeH6KhI2WhYyWhoyYho2XhY6XhIuVhI2Who2VhYyWhY6XkZiinKOro6q0kZqjdnyIdHyHa297aXJ5',
    'bG56aW14i5WeoKexnaOvnaOvnaSuoqavn6awdn2Ha297bXF8dHaCc3eCeX2Id3uGhIuVh4uWhYuXhYyWhYyWhIuVhYyWhYyWhoyYho2XcHeBbHN9dXyGdHyH',
    'eH+Jdn2HhYmVhoyYd36Id36IdnyIhoyYd32JeX2Jd32JeX2IeX2GhYyUiIyVeH+HiIqWi4uVh4uUg4qUiIyXiIyViYyVenyIen6Hen6Hen6Hen6HfoKLfIOL',
    'dXuHdXyGdH2GdXyGdXyGdXuHdXyGhI2Who2XhYyWhY6XhYyWhYyWhYyWh46YdX6Hd36IhYuXhYyWhYyWh4uWho2XhYyWhYyWkZejk5ylpq23lp2noqmzhI2W',
    'ho2XhI2WdXyGdHqGdHuFcnuEcnuEdn2HYGRtYWNvXmJtYGRvaHB7aXF8a3J8anF7dnqGg4yVhYyWhIuTeX2IeX2Id36IcXV+bnV/bXR8b3N8en6HeH+JenyI',
    'a3F9bHN9a3J8aHF6dn+Idn2Hd36Id36Iho2Xdn+Id4CJeX2GeX2Id32Jd36Id36Id36GeHyHhI2WhYyUeX+LeX2Gen6HiIuUhouRhYyWh4uUiIyVh4mVe36H',
    'd4CJen6Hen6HeX2Gf4OMfoGKhIuVhIqWhIuVgomThYyWhYyWhY6VdH2GdXuHd4CJho2XhYyWhY6XhI2Who+YhYuXho2XhYyWkpmjo6q0o6qyo6qyhYyWhYyW',
    'hIuVhYyWhYyWhI2WhY2YhYyWhYyWho2Xh4uWhYyWhY6XhYyWho2Xh46YhI2Wa3J8bHV+b3aAbnV/hYyWhoyYiY2YhYyWhI2UhI2WiY2WeH+Je3+IeXuHio6X',
    'eX2GeX2Gho+WiY2Wh46YiY2Who+Yho2Xho2Xh4uWhIqWhIqWd4CJdoCJeH+JeH+JdX2IeX2Id36Id36Ih46Who+YhI2UhIuThYyUhYyUhYyWen6HeH+Hdn2F',
    'h4uXhoqTh4mVh4uUh4uUiIyVd36GeH+HeXuHho2Vh4uWh4uUhIuVhIuVhIuVdH2Gdn2Hd36IeH+JeH+JdX2IhIqWhYyWhYyWhYyWhYyWho2XhoyYlp2noaiy',
    'l6CphY6XhYuXhIqWhYyWhYyWhYyWhYyWhY6XhYyWhYyWhIqWhYyWhYyWhYyWho2XhYyWhoyYhYyWg4qUhIuVho2Vho2XhYyWhYyWhYyWhYyWhYyWhY6XhI2W',
    'hYuXiIyVho2VhYyUiIyVi46XiIyViI+Xho2ViIqWiIyXhI2WhI2Wh4uWhYyWhYyWhYyWhIqWhIuVhYyWho2Xd32Jdn2Hd36Id36IeX2Gen6HhYyWhYyUhYyU',
    'hYyUhYyUiYyVhYmSeHyFe3+IiYmVh4uWh4uUh4uUh4uUh4uUh4uUh4qThI2Ug4qUeX2GfX2Hdn2Hdn2Hdn2Hdn2Hd36IdnyIhYyWhYyWho2XhYyWhIuVhI2W',
    'ho2XhoyYkpmjoKexoKexhYyWhYyWhYyWhIqWhYyWhYuXhYyWhYyWhYuXhI2WhYuXeYCKeH6KhY6XhYyWhYyWg4qUhYuXhIuVhIqWhIuVh4uWhIqWhYyWhYyW',
    'hIuVhYyWhYyWhYyWhYyWhYyWhYyWiIyVeIGIfYGKfICJho2XiY2Who2Xho2Xho2ViIyViIyVhYyWhYyWhYyWhYyWeYCKeoGLho2Xho2XhIuVhIqWg4eSen6J',
    'eH+Jh4uWh4uUh4uUh4uUh4mVen6Hen6HhouRhIuVeX2Ge3+Ien6He36Hh4uUh4uUh4uUh4uUiIuUh4uWh4uUhIuVeX2Ien6Hdn2HdXuHd36Iho+YhYuXhIuV',
    'hI2WhYyWhYyWhYyWh46YoKexoqi0oqi0nKOtiIyXhYyWhYyWhYyWhYuXho2XiYuYd36GeX2GenyIeX2IeHyHeX2IhI2WhYuXdn2Hdn2HdXyGc3mFdXyGhYyW',
    'hYyWhIuVhIuVg4mVhoyYhIuVhIyXhI2UhYuXhYuXh42ZhYyWiIuUiIyViIyVio2Wh46YfH+IeX2GenyIeX2Gen6HeHyFeHyFeHqGen2Gdn2HeYCKeYCKeYKL',
    'ho2Xho2Xk5eihYyWh4uWd4CJgouUg4mVioqUh4uUh4uUhYmSeX2GeX2GiIuUhYyUen6He3+Ien6Hen6HiYyVh4uUh4uUh4uUiIyVio6Xho2Vd32Jd36Idn2H',
    'ho2Xho2Xho2Xho2XhY6XiZCapKu1o6y1lJynhY6XhYyWhYuXhIuVho2XhI2Wg42Who2XhIuVhIuVhI2WhY6XiZCadn+Idn+Gdn2HeHyHdX6Hdn+IeH+JhYyW',
    'hY6XhYyWhYyWho2Xg42Who+YdXyGdX6HdXyGdXuHdn2HdXyGeHyHeHyHg4mVgYmUkpuilpqjlJ2kk5eglJihlJihlpqjlZmklpqjlJihlJmfkpahiIyXhoyY',
    'iIyVhYyWhI2WhIuVh46Ye4GNg4mVhIqWhY6Xho2XeIGKeX2IeH+Jg4uWhoqThYyUh4uUen6He36HeHyFeX2Ge3+IhIuThoqTfYCJh4uUh4uUh4uUiIyVhYyS',
    'd32Jc3eAdHeAdX6Hd4CJd36IhI2Who2XlpqjpKuzoqu0pay0iI+ZhIyXhIyXhYyWhY6VhoyYhY6XhY6XhY6Xd36IeH+JeHyHd36Id4GKg4uYeH+JeH+JhYyW',
    'iIqWhYyWho2XiI+ZiZCahoyYg4yVhIuVhYyWho2XhY2YgouUhYyWhYyWho2XhY6Xho2Xho2Xho2Xho2XgoqViY2WaW12Z2t0ZWl0YmZxlZmilZmilpmik5qi',
    'lJihkpuilJihlZejkZigk5egh46WhoyYho+YhYyWhIyXhoyYdn+Iho+Yho2Xho2Xd4CJen6JenyIiIqWhIuVhoqTiY2Wen6Jen6Hen6Je32Jh4uUhI2UiIyV',
    'iY2WiIyVh4uUiIyVh4uUhYyUdn+IcXiAcnaBeH+Jd36Id36Ik5yjl56mhY6Xh46YhY6XhoyYiIyXiI+ZhIuVhYyWhIqWhYyWd36IeH6Kd4CJho2XhYuXho2X',
    'g4yVho2XiI+ZdnyIiIyViY2WiIyViYyVhY6ViY2Yk5eilZejhoiUi46XlZmik5egk5ielZmkhYyWhYyWhYyWhYyWhYyWhYyWhYuXhYyWhYyWhYyUhYyWgoqV',
    'Zmp1Z2pzrbK4payyqa22lpqjlpiklZqgpqi0rKy2Y2huYmZvYWVuh4uWh46Yh46YhIuViI+ZeYCKeH+Jdn+IhIqWhY6Xdn+Idn+Ien6HhIuTh4uUen6He32J',
    'e3+IeH+HiIyViYmThYyUh4uUiIuUh4uUh4uUhYyUhI2Uh4uWd36Id4CJdn2HeX2Id36Ih4uUho2Xho2Xho2Xdn2Hdn2Hdn2Hdn2HeHyHd36Id36IhIqWhI2W',
    'hIuVhYyWhIuVhYyWhYyWhIyXhYyUhoqVg4mVhYyWhYyWiIyVho2Xio6XlpmilZejlZejhYmSanF7anN8anF7bHB8bHN9lp2llpyokpimhIuVho2XhYuXh4uW',
    'hYyWhYyWho2XhYyWhYyWhYyWho2VeXuHYGRtX2NsXWFqp662rbG8qa22p6m1YWNwbnJ9bnJ9bHV8bHN9anN8a3N+c3qEh46Yd36Idn2HdXyGhIqWeoGJeX2I',
    'd36IdXuHen2GhoqThoqViIyVg4aPgYWOhYyUhoqVhYeTiIyVhYyUh4uUhYyUhYyUh4uWhYyWeXyFd36Id36Ien6Jd36Idn2HhIuVhYyWho2XhI2WhYyWhYuX',
    'hYyWhI2WhIuVho2Xho2XhIuVhYyWhYyWkpmhkZigkZqjk5qig4qUa3J8aW97anF7a3J8bXR+en6Jen6Hen+Fen6Hen6HeX2GeX2IeH+Jd36Id3+KeoGLdnyI',
    'aXJ7aW97a3F9bHN9anB8aXB6kZqhho+YhYyUkZiihYyWho2XhYyWh46Yho+YhY6Xh46YdnyIdXyGd36IeH+JeHyHdX2IdnyIdn2Hd36Id4CJeH+Jh46YgoyW',
    'dnyId36Id36IeYCKhI2Wdn2Hd36IiYyViIuUh4ySh4uUhI2WhIuThoqThoqThYyUhYyUiIyVhYyUiIyVgYWOiYyVhYyWhYyUhYyWfICJen6Hgo2Td36Id36I',
    'hYyWhY6XhYyWhI2WhYyWhYyWhYyWhY6XhIyXaXB6a3J8a3F9a3J8anN8a3R9anN8aXJ7anF7bXR+eH+Jd4CJeH+Jen6KeYCKh4mViIyVh4uUho2Vho2ViIyV',
    'hYyUh4uUhIqWhIqWdX6Hd32Jd36IeX+LbHN9bnJ+a3R9eIGKanN8a3R9cXWBbHN9hIuVhYuXhY6XhI2WhYyWhIqWg4yThIuVdn+Idn+Idn+Id36IdX6HhIuV',
    'hI2WhI2WhI2UhY6VhIuVg4yVd32Jd36Ien6JeIGKhYyWiIqWhYyWh4uWh4uUh4uUh4uUhYmShIuViIyVhYyUdnyIh4uUiIyVho2VeH+Je32JeoGLe4KMhYyW',
    'hIuVeH+Jg4mVh4uWdnyId36IanF7anF7anF7anF7anF7anF7anF7aXF+anB8dn2Hdn2Hdn2Hdn2Hdn2Hdn2Hdn2Hdn2Hd36Idn+Idn+Id36Id36Ien6JfICJ',
    'e36Hen6Hd36Id4CJhYyUiIqWh4uUh4yShYuZhYyWhYyWho2XeH+Jd32JdH2Ga3R9eH+JdnyId36Id32JeH+JeH6KbHN9e4KMho2XhYuXhYuXg4qUhIuVho2X',
    'dn+Idn2HdXuHhIuVhI2Who2Xh4uWhYyWhYyUho2Xg4qUhYyWhoyYdn2Hdn2HeX2JhYuXhYyWhYyWhYyWh4uUh4uUhoqTiIuUh4uWh4uUho2Vd36Id36GhIuV',
    'eYCKeYCKe3+KfYSOhYyUh4uUeYCKgouUhIuVhIuVdH2Gd36IdXyGdnyIdXyGdXyGd36IdX6Hdn2HdXuHd36Iho2XhYyWh4uWhoyYg4mVg4qUdn2Hd32Jdn2H',
    'dn+IdXyGhIuVhoqWhIuVhYyWhYuXhYyWhYyWhYyWhIuViIuUh4uUhYyUhYyWhYuXeH+Jd36Id36IdXuHhYyWhYyWh46Yh4uWdn2HeH+JeH6Md36Id36Id3uH',
    'd36IhYuXhI2UhYyUho2XhYyWhYuXg4uWhYuXhYuXd36IdnyIhYyWhYuXg4mVg4qUhIuVhIqWhYyWdnyIhIqWhYyUho2Xho2XhYyWhYyWho2VhIuVeXuId36I',
    'h4uUhI2UhYyUd32Jd36Ien6Kd36Ien6KiIyVhYyWhYyWhYyWiIqWlJeghIuVhIuVdnyId36IdXyGdn2Hd4CJdn+IdnyIdnyIhYuXhYyWh4uWhYyWhY6XhYyW',
    'd36IdXuHdn2Hdn2Hdn2HhYyWh46YhYyWhYyWhIuVhIuVhYyWhYyWiIyVen6Hho2XhYyUhYyUhYyUhYyWhYuXhYuXhIuVhYyWhYyWhYyWdn2HhoyYd36Iho2X',
    'd36Idn2Hd36IdnyIdn+Ig4qUdnyIdn2HdX6Hdn2HdXyGdn2Hd36Id36Ih46Yho2XhYyWhY2YhYyUho2XhYyWho2Xc3qEcnmDdHyHho2Xho2XhYyWd4CJhYuX',
    'hIqWhYyWeH+JeX2IeHyHdnyId4CJho2XhYyWdnyId36Ien6Jho+YhYuXd36IhYyWhYuXgIKPfYaPhoqVhIuVg4qUd36Id36IhYyWhYuXho2Xho2XhYyWh42b',
    'hI2Who2XhYuXdn+IhIuVhI2WeHyIdn2HhIuVhI2WhI2WhIuVhIuVhIuVhIuVhYyWhI2WhYyWhIuVhIqWc3yFb3N8cnV+cHR9bXR8b3N8bHN7hYyWhY6XhI2W',
    'ho2XhY6XhY6Xd32JeoGLeYCKdn+Id36Idn2Hh4uWhIqWhIuVho+YhYuXho+Yho2XhYyWd32Jd4CJeH+Jd36IhYyWhYyWg4yVhIqWgouUeoGLdH2Gc3qEcXuE',
    'd36IeYCKhIyXho2XhI6Xho2XhYuXhIqWdn6Jen6Jen6JeH+JhY2YhYyWhIuVho2XeX2JeYCKho+YiI+ZeYKLhYyWhYyWeoOMd4CJd36IhIuVhIqWd36Id36I',
    'hIuVhYyWhYyWhIqWhYyWdX6HdHuFdn2HeH+Jdn+GdnyIhYyWhY6XhIuVg4yVhIuVhIqWhIuVg4qUhIuVhIuVhIuVhI2WhIuVho2XcHR/b3aAeIGKeYCKdXuH',
    'dH2Gdn2Hd36Ien6Jd36IeH+Jdn6JhYyWhYyWho2XhYyWhIuVgouUhI2WhYyWhoyYhYyWhYyWhI2Wg4mVhIuVhIuVg4mVhYyWgouUgYqThYyWhIqWdn2Hdn2H',
    'd36IdnyIdH2GdXyGcnmDcnmDd32Jdn+GeHyHhYyWhYyWho2Xho2Xd36Id36Idn+IeH+JhYyWhoyYhYyWh4uWg4mVhYyWg4yVhYyWe3+KeH+Jho+YhYyWgIeR',
    'dn+Gd32JiY2WhIuVd36Id36Idn2Hdn2HdXyGdn2Hdn2HdX6Hdn2HhIuVhIqWg4qUhYyWhYyWhIuVhIuVhIqWhIuVhIuVhIuVg4mVhIqWbHN9bXR+bHN9a3J8',
    'anF7bHN9h46WhYyWh4mVg4mVhYmUhYyUhYyWhoqWg4yVg4yVd32JdnyIdn2Hd36Id36IeH+JhI2WhIqWho2Xd36IdXyGdn+Idn2Hdn2Hd36Id36IdXyGdn2H',
    'dXyGdn2Hdn+IeX2JeH+HdXyGc3mFdXuHhYyWho2XdHiEcnmDd36Id36IeH+JeHyHg4uWdn2Hd3+KhIuVd36Idn2HenyIhoyYho2XhYyWeH+Jen6Jh4uXho2X',
    'hYuXd32JeH+JhYyWhIqWhIuVe4GNfIONd36Id36Id4CJd36IhY6XhIqWhYuXhYyWhYyWhYyWhYyWho2XhIqWdn2HeYKLeYCKbXWAbXR+bXR+bnV/bnV/d32J',
    'dn+Id36Id32JhYuXhIuVhIuVgoiUhIuVhYuXhIuVhYyWdn2Hdn+Id36Idn2HdnyId36Id36IhIqWhYuXho+Yh5CZhIqWhYuXhI2Who2XhYyWhYyWhYuXhoyY',
    'h4uXhIqWh46Yd36Id32JeHyIdn2HhYyWhYyWhIuVhI2WhYyWd4CJdn2Hdn2Hd32JcHmCcXiCcXiCcXiCcnmDeYCKd36Idn2Hd36Gd36IcXeDd36IeX2IenyJ',
    'iIyVeH+JeYCKen6HhIqWh4uUh4uUiYuXdn+IdnyIhYuXeX+Ld36Id36Id36IeH+Jdn2Hd36IhIuVhIuVhIuVg4yVhIuVg4uWbXR+bnV/en6KeIGKb3aAcHaC',
    'b3aAbXN/bXZ/bnV/b3aAd36Ien6Jdn+Idn+IdnyIhIuVhIuVhYyWen2Ed3uHdn2Hdn2Hdn2HeX2IeHyId36Id36IeX2IeX2Jd36Id36Id4CJd36IhIuVhYuX',
    'hYyWhIuVhIuVg4qUhIuVhYyWhIuVhIuVg4yVhIuVhIqWd36Idn2HeHyHd36IeH+JeX2Id32Jdn2Hdn2Hd36Idn2HcHmCcXiCcXiCcXiCcXeDcXiCd36IeHyH',
    'd36IcXiCcXiCd36IeH+Jd36IeH+JdnyIhIqWhYyWiIyViIyViYyVeH+Jd36Id36Ien6JeH+Jd36Id36Id36Id36Id36Idn2H'
].join('');
const STONE_ATLAS_RGB_BYTES = Uint8Array.from(atob(STONE_ATLAS_RGB_BASE64), character => character.charCodeAt(0));
if (STONE_ATLAS_RGB_BYTES.length !== STONE_ATLAS_SIZE.width * STONE_ATLAS_SIZE.height * 3) {
    throw new Error('Fallback RGB da folha STONE tem tamanho inválido.');
}
const uniqueStoneColors = new Map();
for (let offset = 0; offset < STONE_ATLAS_RGB_BYTES.length; offset += 3) {
    const color = [...STONE_ATLAS_RGB_BYTES.subarray(offset, offset + 3)];
    const key = color.join(',');
    if (!uniqueStoneColors.has(key)) uniqueStoneColors.set(key, Object.freeze(color));
}
export const STONE_PALETTE = Object.freeze(Object.fromEntries(
    [...uniqueStoneColors.values()].map((color, index) => ['p' + String(index).padStart(3, '0'), color]),
));

// x/y são coordenadas lógicas na folha 96×64. sourceX/sourceY/sourceCell
// apontam para o recorte original 416×416 da imagem enviada.
export const STONE_ATLAS_FACE_CELLS = Object.freeze([
    Object.freeze({ face: '+Z', tile: TILE.STONE, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+X', tile: TILE.STONE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+Y', tile: TILE.STONE_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '-Z', tile: TILE.STONE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-X', tile: TILE.STONE_ALT, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-Y', tile: TILE.STONE_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 }),
]);
const FACE_BY_NAME = Object.freeze(Object.fromEntries(STONE_ATLAS_FACE_CELLS.map(cell => [cell.face, cell])));
const wrapCell = value => ((Math.trunc(value) % TILE_PX) + TILE_PX) % TILE_PX;

/** RGB opaco de um texel da folha lógica 96×64, com wrap da folha inteira. */
export function stoneAtlasPixel(x, y) {
    const u = ((Math.trunc(x) % STONE_ATLAS_SIZE.width) + STONE_ATLAS_SIZE.width) % STONE_ATLAS_SIZE.width;
    const v = ((Math.trunc(y) % STONE_ATLAS_SIZE.height) + STONE_ATLAS_SIZE.height) % STONE_ATLAS_SIZE.height;
    const offset = (v * STONE_ATLAS_SIZE.width + u) * 3;
    return [...STONE_ATLAS_RGB_BYTES.subarray(offset, offset + 3)];
}

/** RGB de uma face; coordenadas fora de 32×32 repetem o recorte sem alterar pixels. */
export function stoneFacePixel(face, x, y) {
    const cell = FACE_BY_NAME[face] ?? FACE_BY_NAME['+Z'];
    return stoneAtlasPixel(cell.x + wrapCell(x), cell.y + wrapCell(y));
}

// Mantém os contratos antigos: a pedra lateral padrão e sua variante continuam
// sendo a base exata dos minérios e das lascas, sem DOM nem THREE.
export function stonePixel(x, y, alt = 0) {
    return stoneFacePixel(alt ? '-X' : '+Z', x, y);
}
export function stoneTopPixel(x, y) { return stoneFacePixel('+Y', x, y); }
export function stoneBottomPixel(x, y) { return stoneFacePixel('-Y', x, y); }
export function stoneSideXPixel(x, y) { return stoneFacePixel('+X', x, y); }
export function stoneSideNegativeZPixel(x, y) { return stoneFacePixel('-Z', x, y); }

/** URL com hash do conteúdo; a cópia síncrona acima é o fallback headless. */
export function stoneAtlasAssetUrl(base = import.meta.url) {
    const path = STONE_ATLAS_ASSET.replace(/^\.\//, '');
    const version = ASSET_VERSIONS?.[path];
    return new URL(version ? `${STONE_ATLAS_ASSET}?v=${version}` : STONE_ATLAS_ASSET, base).href;
}

let atlasImagePromise;
/** Carregamento browser opcional; falha ou ausência de Image preserva o fallback. */
export function loadStoneAtlasImage(ImageClass = globalThis.Image) {
    if (typeof ImageClass !== 'function') return Promise.resolve(null);
    if (atlasImagePromise) return atlasImagePromise;
    atlasImagePromise = new Promise(resolve => {
        try {
            const image = new ImageClass();
            image.onload = () => resolve(image.naturalWidth === STONE_ATLAS_SOURCE_SIZE.width && image.naturalHeight === STONE_ATLAS_SOURCE_SIZE.height ? image : null);
            image.onerror = () => resolve(null);
            image.src = stoneAtlasAssetUrl();
        } catch {
            resolve(null);
        }
    });
    return atlasImagePromise;
}
