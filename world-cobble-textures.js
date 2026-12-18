// Textura COBBLE: fonte enviada preservada em assets/; cada região quadrada da folha 3×2
// vira uma face 32×32 por nearest-neighbor. A tabela RGB é o fallback síncrono
// (Node/ícones/minérios/partículas); o navegador também assa os mesmos recortes do PNG.
import { ASSET_VERSIONS } from './asset-versions.js';
import { TILE, TILE_PX } from './world-catalog.js';

export const COBBLE_ATLAS_ASSET = './assets/cobble-atlas-v1.png';
export const COBBLE_ATLAS_SIZE = Object.freeze({ width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
// O original tem seis regiões 416×416. O jogo usa 32×32 por face: escala 13:1,
// com o texel central (offset 6) de cada grupo — não altera a fonte de 1248×832.
export const COBBLE_ATLAS_SOURCE_SIZE = Object.freeze({
    width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
});
const COBBLE_ATLAS_RGB_BASE64 = [
    'dnmAd3qBd3qBeHuCdXZ7OTxBeXp/eXp/dXh/d3p/eXp/eXmBeXp/d3d/XFxkPD1Ce3qAd3qBd3qBd3qBd3qBd3qBW15ld3qBdnmAent/OTxDeHuCd3qBd3qB',
    'eHuCeXyDeHuCeHuCeXp/enuAdHV6PD1Ce3p/eHuCeHuCe3qAeHuEdnmAeHuCeXp/XF9mPj9DenuAdXh/eHuCeHuCeHuCent/f3+HenuAenuAfH2BOzxAenuA',
    'enqCenuAe3yBent/enuAenuAenuAent/OzxBe3yAenuAent/enuAfXyBkJGVenuAenuAent/enuAent/f4CCenuAenuAenuAenuAe3yAQEFFenuAenuAd3qB',
    'YmVsOjtAeHuCeXyDd3qBd3qBd3qBd3qBeXyDX2Blb3B1P0BFXV5jeXp+eXp/eXp/eXp/eXp+enuAfHuBW1tjPj1CYF9kd3qBd3qBd3qBd3qBe36Fd3qBd3qB',
    'd3qDWVlhPz5EeHuCd3qBd3yCeHuCeHuCeHuCenuAfX6DX2Blb3B1Pz5EZGVpenuAent/e3yBenuAenqCe3yBfn2DXl5mPj9DX2JpeHuCeHuCeHuCeHuCeHuC',
    'e3yBenuAe3p/XF1iPT5Ce3yBenuAenuAenuAenuAenuAe3yBenuAfHyEPj1DenuAeHuAenuAe3yBaGltfH2BenuAenuAenuAe3qAfHuASkpMe3t9e3yBenuA',
    'e3yBYWJmQEFFfX6DfHuAe3uDYWRrNzpBeXmBeHuCeHuCd3qBdnmAenqCW15lenqCb25zQD9FXV5jX1xje3yAfHuBYWJmWFleXF1iXF1iXVxiOzxBXl9kYF9l',
    'd3qDd3qBe3p/fH2CdnmAWltgXVxkPT1FPT5DW1pienuAenqCeHuCeHuCeXp/e3yBXl9kfX6Db25zQD9EXFthW1xhenl/enuAbG1yW1xhW15nXWBpPD1BPj9E',
    'UlNXYGBoenuAenuAeHuEd3qBe3yBe3yAYF9lW1xhPj9DX2BkfXyCenuAenuAe3qAe3uDeXp/X2BlYGFmQUBFSklOREVKPj9EQUJGQ0RIXl9he3yAenuAenuA',
    'eHl9Y2NlR0dJXl1ifH2BfXuAYF1kQT5FSElLS0xROjk/OzxBPT1FPUBFeHl+enqCeHuCeHuCdXh/fHyEXl9kYF9lPj1DVFNZXF1iXl9jX2BlYWBmcG91cXB2',
    'a2pwXFthPz5DPj9DOzxBPz5DX15mXV5jXVxkXFlkW1tjOjtAOTo+ZmdrOzxBOTxBXl5oe3uDeHuCeHuAeXp+dXZ7XV5jXV5jPT5CPj1CQEFFX2BlX15kXFxk',
    'Xl1iXl9kXmFmOzo/kpOYlJOYOzxBOjtAXFxkXF9mW15lWl1mXmFoYmFmPD1CPT5CQEFFODk9Xl1je3yBe3qAfH2Cf4CFZGNpZGJnZGVpPj9Ec3R5lZaYlZeW',
    'k5SYjo6QRENIYmNnf3yDe3p/ZWVnRUVHPDw8QUJEYmJiYF9lQkJElJWXlZWXe3p/enqCd3p/e3yBOz5FV1pjeXyDdnmAeHuCOztDOjtAP0BEPj9Dp6isnqKl',
    'j5CUl5iaPj1CQkFHc3J3c3J3RERGQ0JHk5SWe3p/fHuAe3uDZmVqOTo/ODk+Pj9DlJWajI2ReXp+eXmBe3yAZGNoPD1CWFhgOjtAOzxBOjk+PT5DPz5EOzxA',
    'oaWomJmbioqKlpaYPTxBQkNIOzxBODk9mpmeeXp/e3qAenuAent/enl+eHl9OjtAOjtAOTo/fH2Ce3yAe3yBfX6Ce3yAZWZrPz5DX2BlNzg9Nzo/OzxBPj1D',
    'Pj9DTE1PlZaaenuAenuAenuAe3qAe3yBfH1/R0hMR0hMRkVKmZmblpWae3yAfHuAeXp8P0BCgICAfH2BfHuAfXyBeXyDeHuCeHuEd3h9PUBFQEBINjlANzxC',
    'k5SZeXp/U1JYNzY7eXp+e3yAenuAfXyBZGJniYeKPj4+PDw+REVHlJKXenl+enuAenuAenuAeXp/YGFmYWJmdnd8ent/enuAenuAd3qBeXp/W1tjOzxBTU1V',
    'lJWak5SYe3yAe3yBOzxBNTY6h4aLhYWHhIWJiIiKhIWHmZidX2BlPT5CenuAenuAent/enuAe3yAenuAfH2CgIGFm5yglZabfH2BenuAfH2CXl9kenuAfH2B',
    'PD1BQEFFk5SWlJWXfn2Ca2xwOzo/lJWZeXp/enuAent/eXp/enuAeXp/ent/fHuAZ2hqlZWXfHuAenuAent/ent/e3x+YmNlPj5AfHuBe3yBe3yBeHuCeHuA',
    'eHuCe3p/OzxBXmFokpOXlJWZdnmAeHl+d3Z8Pj9Dent/e3qAenuAfH2BfHuAeXp+eXiAZ2dpgICCfHuAenuAenuAe3qAenuAent/Y2JnjY6SfXyCenuAenuA',
    'eXp/eXp/ent/XVxhPj9EkZKXdnd7e3yAenuAent/XFxkVVVXhYWHhYWHhIWJhYaKhIOIXVxhbGtwPj1CeXp+enuAent/enuAent/fHuBe3yAXV5jmpibenqC',
    'e3yBfHuBfXyCenuAeXp/eX2APT5CmJiae3yAe3yBfXyCfXyBQ0RIlJWZent/enuAeXh9eXp/eXp/enuAenqCPTxBj5CSfXqBe3yBe3p/ent/e3p/e3p/eXh9',
    'XV1fWVdce3yAfXyBfH2CWlpiWlpiW1pieXp/j5CVenqCfHuBeHl+eXh+eHl+Q0JHeXyBe3qCe3yAYmBlenl+enl+enl+Z2dpYF9keHl+enuAfHuBenuAenuA',
    'fX6DX2BlkJGVe3uDenuAe3yBeXp/fHuAXF1ib3B1Pz5ElZSZent/enuAenqCenuAXl9kQkFGhoaGhoWKhYaIhYWHX15kcnN4cHF2PDtAYGFlf36DenuAenqC',
    'e3qAf36EXl5mW15lk5ObenuAfn2Cfn2DXl5menl/ent9eXh9PTxBmJiae3yBe3yBe3yBe3yAQkNHe3yBe3qAenuAeXp+eHl+eXp+ent/fHuBPT5Cenl/enqC',
    'e3p/e3p/fHp/e3p/e3p/gH6DYGBgPj5AVFVZV1hcPD1COjpCNzc/Oz5FgYKGfHuBd3qBenuAeXp/dnmAX2BlPj1CYmBlX11ienuAeXp+eXp+eXp+e3yAXFtg',
    'PDw+YGFlfXyBenuAfH2Ce3h/YmBlY2BnQD9EXF1heXp/fn+DTk9UcnV6cHF2W1xhQkNIeXp/enuAent/enuAenuAX2BlSElNeXp+hoaGhoeJhYeEeXh9b3B1',
    'cnN3QUBFQD9EPT5DW1xhX19nY2RpXl5mXl5mYGFmPD1BY2JnXVxie3p/eXp+eXp+ent/YmNnOTo8e3p/enuAe3qAe3yAfXyBQkNHfHuAenuAeXp/eXp/eXp/',
    'eXp/eXp/X15jPD1CenuAenuAeHl9e3p/e3p/e3qAe3p/XVxiSkpKmJmbenuAeXp/enl/eXp/eXmBfX6CVFded3p/dXmCeXyDeXmBYWBmYmNoPTxBaGdseXp/',
    'enl+enl+ent/YGBiXVxhQkJEQUFDPj5AXV5ie3p/fXyBX2BlYF9lR0ZLTEtQOzo/SEdMamtwXF1icXB2cXJ3Y2RoQ0JIY2JoYGFmXFthe3yAXl9kXV5jSktP',
    'e3p/YGFlX2BlXV5jcHF2c3R4QkNFg4SIfH2Bent/f36DPT5CPj1DXl5mPj9EPj9DP0BEWltgent/enuAenuAe3yAYGFmdnR5PD1BfHuAenuAent/enuAeHd8',
    'RkdLenl/fHuAe3yAeXp/eXp/e3p/X2BlP0BEQEFFfH2BfHuBeXp/eXp+e3p/enl+X19fR0lIkZKUenl+e3yAeXp/enuAeXp/dnmAeXp/PT1FcXF5d3qBd3qB',
    'TEtQYl9mj5CSjY6QOzo/d3h9e3qAXVxhXFthXl1jRkZGk5SWe3p/eXp+Ozw+Y2JnYF9lYF9lQEFDmJiae3yAgoOHbmtybm1yXltiWl1iX2BkPz5Dl5eZmpme',
    'T1JXRURJOzxAXl9kXl9kXl9kXFthXl9kXV5jX2BkXF1hXF1il5iafH2Bfn2CfH2Ce3yBe3yBfX6CPj9Dnp+jd3h8e3yBZmdsW1xhent/eXp+X2Blbm90WVpf',
    'UVJWPj9BOjs/PDo/QEFFQ0JHPD1BQkNHfH2CenuAenuAeXp/YGFmQD9EdXZ7eHl9Q0RJXFthX15jXF1hXVxhXV5gOTo8fXyBenuAenuAent/eXp+eXp/eXp/',
    'eXp/eXp/YGBoPT5DODk+Nzo/kpOXnJugf3+Bent/Pj1CZGNpY2BnQ0NFQUFDe3p/Tk9RfX6CfXuAfHuAe3t9QEBCYV5lZGNol5iae3yAenuAe3h/PDtAdXB3',
    'X15kYWBlQT5FWllefHuAenuAfHuBfXyBhIOIl5iaZGRmOzpAZGNoYWBoXl9jXl9kXl9kOTc8ent/fHp/fXyBeX2Ae3yAe3yAfHuBOzxBlZSZfH2CfH2Ce3yB',
    'PD1CYWBlX15jX15kYF9kQUJGOjs/lZaal5eZlZSafHuAfXyBfn2CQkNHcnN3fHuDaWpuY2RpOjs/dnd8e3yAeXp+R0ZMPzxFOzhBPzpBQD9EPz9Be3t9fnuC',
    'e3qAeXp/ent/ent/eXp/enl/eXp/eHl9VlZeVllgY2Nrk5SWenuAent/enl+j5CSQEBAioqMk5OTenl+fXyCe3yBenl/Pz5DfXqBfXuAX15jPj5AQEBCOjs/',
    'fHuAent/fXuAfHuAXFlgPTxBmZqclpWbPTxCZmVqfH2Ce3qAent/e3yAfH2Ce3yBfnx/lpaWOzs9QkJElZWXnZ2dPDw+QEBCe3yAent/e3yAe3yBenuAe3yB',
    'fH2BPz5DlJWZe3yBe3yBfH2CfH2CPj1CPkJFPT0/g3x2ODk9e3p/enl+fHuAe3yAe3yAent/fX6DfH2BSklOmZidm5qgl5abPj9Dd3h9d3h9ZGNpoJ+klpeb',
    'fHuAe3yAe3yAg4OFTExOfHuAenuAeXp/eHl+eXp/enuAenuAeXp+WFhgSUlRj5CVe3yAenuAd3qBenuAent/ent9QD9Fr6+xe3x+e3yBenuAe3yBeXp/QkJE',
    'YF9kYWBlQ0RGNTY4oKGjnJyeY2Rme3yAenl+e3yAYGFllJSWenl/e3qAeXp+QUJGf36Dent/enuAenuAenuAe3yAfHuAY2JnP0BCmJaZe3t9e3yAf32AQEBC',
    'ent/fH2BenuAenuAent/ent/RURJVFValZaafH2Be3yBe3yBfH+EX2BllZGIlpGLhH1zPz5De3yAe3yAe3yAe3yAeX2AfHuAfn+DY2JoSElNlZaae3yBe3yA',
    'fXyBRkdLXl1iNDU5k5SYfHyEe3yBenuAenuAe3h/Pjw/f3+Bent/eXp/eXp/eXh+eXp/eXp/XF1hYGFmS0pPeXp+ent/ent/eHuCent/X2BkQUJGmpideHl+',
    'Y2Jne3yAenuAeXmBeXp/XFthPz5DQD9EsrSzo6WkeXh+fn2CmJqZPT0/YF9kZWVlkJCSent/e3h/e3qAd3t+amluX15kXVxhe3p/ent/fHuAe3yAW1tdOTo8',
    'lJSWfn6Ae3yAe3yAe3p/d3h6XmBffHuBenuAe3yBX15jcXJ0XF1iZGNogIGFfH2BfHuBfH2CZGVpPT0/gXpygHt1gXpyaWdoYWJme3yAfH2Be3yAe3p/fX6C',
    'X19hS0tNeHl9e3yBe3yAfHuBenuAeHl9RUNIlJWZenuAe3yBenuAenuAenuAent/fX6APD0/WllfW1xhW1xgXF1hXV5jPD1BPj9DQkZJf4CFfHuBenuAent/',
    'Wl1kXF1iXV5jR0ZLe3yAeXp/eHl+X2Bke3yBeXp/fHuAX2BkOjk+qKiqnp+hfXyBfHuAe3yAe3yAlZWVQUFDOjo8lJSWenl/eXp/eXp/e3yBX15jQ0JHXF1h',
    'e3p/fn+DXVxiXl9jXF1hQ0NFeXl7e3yAe3qAe3p/e3yAenp8QkNFYGFjX11icXB2b25zdXZ6Xl9kYF9lhIOIe3yAent/X2BlPj9EmpWSgHt1f3p0gnlygntz',
    'YGFmYGFlf36DgH2EXl1iXF1iUVFTkZKUfHuBenqCent/enuAe3yBe3yBPj1ClZaaenuAenuAeXp+enuAenuAfHuBe3yAQkJEaWlrlJOYkpaZlZSZlZSZlZSZ',
    'eXp/WVheW1xhe3yBe3yBfH2CQkFHQkJKPj9DZ2hsenuAeXp/dnp9enuAfHuAg4KHbmtyamtvQD9FpKSmfXyBfHuBfXqBfHuAfXuAe3p/eXh9QD9ElZOWenuA',
    'eXp/eXp/eHl9e3p/d3Z8Pz9BPz9BPz5DPz9BOzs9Ozs9iYmLe3qAe3l+e3p/e3p/fHuAYF1kW1tdQEBCXFtgcm1zXV5iXFxkWVpfP0BEOjk+YmNnX2BlYGFm',
    'jomDf3p0f3p0fnlzgXpygntzPz5DPDtAOjk+QEBCUlNXVVRZREVJe3x+enuAe3qAenuAenuAeXp/fXyCRkVKf32Ce3qAe3qAeXp+eXp+eXp/eXp/Xl1jPDw+',
    'lpaYgH6De3yAenl/eXp/enl/e3p/e3yAOTo/SklPOjtAPD1CeXyDi4qQcnN3OzxAfXyBenl+e3p/enmBenl/YmNoWVhdbm1yUk9WnZuee3p/e3yAenuAent/',
    'ent/e3p/YF9kYmJkX2Bie3p/enl+YWBlenl+enl+Y2FmQUFDenl+e3yAe3yBjIuQOTk5REREfHx+e3qAe3p/e3x+e3t9X15jQ0NFeXl5Nzc5WlpcQUFDOTk7',
    'k5KXkZKXkZGTk5SWPj9EOjk+gHxzf3p0f3p0f3p0gntzhH13Pz9BbW1viIiKe3yBfH2Bk5OVSEhKaGhqe3qAent/enuAe3yAe3yBfH2Bfn+DenqCenuAenuA',
    'eXp/eXp/eXp/e3p/XFthR0dHdnp9enl/eXp/d3p/enuAeXp/eXp/eXp/QUJHV1hclJWZe3yAeHuCeHuCeHuCeHl+UVJXX2Blenl/eHl+Y2RpZWZqPTxCOzo/',
    'QD9EX2BkfH2Benl+e3p/e3p/e3p/enh9YF9kYF5jSkxLXV5geXh9eHd9eXh9YWBlc3R2fHuAenuAe3qAfHuAfH2BfH1/fH1/XF1fXVxifHx+fn+BX15jXF1h',
    'YmJkenp6eXp8Pj9DlZaYenl+d3p/ent/enuAfH2CZGNpOzxAgHxzfnt0f3p0fXpzgXp0YV9gQUBFfX6Ce3yAe3yAe3yAfHuAfX19QUJEXV5jenl+e3yAXV5i',
    'Xl9jQD9Ef36Ee3yAe3yBeXp/eXp/e3p/d3h8enl+X19heXp+enuAe3qAenl/eXp+eXp/eXp+eXp+YmNnZ2htlJWZfH2Be3yBeHuCd3qBeXyDX2JpQUBIYF9n',
    'XV5jXV5jYWFpPT5DmpuffXyBfXyBQkNIgH+Ee3p/enl+e3p/e3p/enp8Xl1iaGZpPj5AXV1fXl9hfHuAX2BkSEhIj5OUe3yAent/ent/ent/fHuAe3yAYmFm',
    'PT0/XFthXVxiYmJkPkA/QkJEZ2hqdXR6eHl7mZmbeXp+eXp/enuAeXp/eHl+eHl+eHl+YWJmhIB3fXpzf3p0f3p0hH13ZWVllpaYfH2BfH2Be3yAe3yAe3yA',
    'ent/Y2RmQEBCXFthXl1iQUFDQD9EQD9EPj5AYF9le3yBfHuAe3p/eXmBXl1iX11iP0BCVlhXfH2CfHmAenuAeXp/ent/enqCeHx/YmFmlJOZfXqBe3yAe3yB',
    'eHuCeHuCeXmDW15nPT1Fmpugmpufi4mOgoGGOzo/enl/e3qAenuAeXp/QT9EXl1jfnmAenl+end+WlpaX19hk5KXpKSmnJ2hSUlJPz9BT09RQ0FCfHuAe3qA',
    'e3p/ent/ent/e3p/eXh9XVphQkJEQEFDfHx+lZWXkZGTfX1/fn6APz9BkJCSZ2htYGFmeXp/enl/eXh9eXp/enl+eHl+WltgOz5DOjtAQkFJPj1CPj1CPj1C',
    'fn+Be3yAe3yAfH2BfHuAe3yAfX1/Y2RmfX19lZOWm5mckJGTe3yAent/e3yAPj5AYF9kXl1iW1pgXl1jRUVHlpaYjY6QQUFDYmJkenl+eXp/eXp+enl+XVxi',
    'WVlbRURJfXuAe3yBenuAenuAeHuCe36FW2BmPj5GlZabk5abe3uDd3qBeXmDPj1CenuAent/eHuAfH2BOjk/XFthYF9kX15jXl9jRERGiIiKkZGTfHx+fHx+',
    'fHuAfXuAYWFjPT0/e3p/e3p/e3p/ent/enl+gH6DX15kXVxiVlVakpKSmJiYe3yAe3p/fnmAfXuAgoKCdHN5cnF2bG92b293fH2Cenl/eHl+eHl9Wl1iYmJq',
    'X15kjo2SfHuAfn6AfXyBQUBFZGRmgH+Ee3yBe3yAe3yAfX1/YGFjOjs/lpaYfX1/fXyBe3p/enuAenuAe3p/Q0NFPDtAPj9BPT5AjIyOjY2Pe3x+enl/fHx+',
    'QUFDZWVnenl+Xl1jYGBiYWBlPD1BQkNHaWlxfH2Ce3yAe3yBWl1mW15nOTxDOztDkpOYeHuCeXyDeHuCd3qBdXh/QD9Ffn2Denl/e3qAQUBFOzxAlJOZl5ic',
    'PDtAODc8end+fXyBo6Wkent/ent9ent/ent/Xl9hXVxhent/fHuAe3p/YF9kXl1jYWBlREJDlJSUent/e3p/ent/ent/enuAfHuAfX6CRERGb3B1bXB3a3B2',
    'bnF4cXJ3XF1iW1xhOTo/ZGNofXyBe3yBenuAe3yAent/fX6ATU1PV1hccXFxW1pfYGFjX2BlQ0NDoKCie3t9e3yAenuAe3yBenuAenuAe3qCfXyBSUhOlZWX',
    'eXl7e3p/ent/ent/eXp+ent/eX1+QkJEPj5AQEBCkpKUmZqcent/eHl+TElQS0xRXF1iX15mNzpDODtCODtCgIOIeHuCeHiAd3qBd3qBd3qBdnmATEtRVFVa',
    'Z2ZuP0BFj46Ufn2CfHuBe3yBVVZbPDtAe3yAe3yAe3p/eXp+enl+fHuBZmdpbG1xQkJEPz9BPj5AOzw+PDw+Pz8/PT5ATE1Pf4CCfHuAent/ent/ent/e3yA',
    'enp8Xl1jPDtAa2xxb3B1bm52bG92bXB3XWBlYmNnR0hNeXp/ent/fHuAXl9keXp+enuAfHuAeXh9PDw+PT5AQEFDOzs9Q0NFQkNFmJmbfH2Be3yBenuAenuA',
    'e3qAeXp/e3yAe3x+TU1PlZaYeXp+ent/ent/ent/eHx/e3yAfH1/XV1fmJiYlJWXe3p/e3yBe3yBent/OzxASEdNPj9EOzo/dXh/dXh/WVxjXmFoeHuCeHuC',
    'dnuBd3qBd3qBWFtia251PD1Cj5CVenuAenuAeHuCfHuDe3yBen2COzo/enl+eXp/enuAe3qAe3h/e3p/XFtha2xwYF9klZWXe3qAfHp/eX2AeXp+X15jYF9k',
    'YmJkent/fH2Be3p/e3p/ent/enl+dXZ6RERGRkVKSElOP0BEQD9FOzxBPj1CPj9Eent/fHuBYGFmfX6DfHuBe3p/eXp+eXp+W15jPDw+d3h8fHuAfXyBe3p/',
    'Ojo8e3yAe3yAeXp/e3yAenuAfH2CXFthe3yAe3yAOjs9fHp9e3p/ent/ent/ent/ent/ent/Xl5gPDw+eXh9e3yAenuAenuAe3qAenuAY2NrSElNeHd9ent/',
    'dXh/dnmCX2JpW2BmXWBnd3qDeHuCdXh/WVxla251amx4OjtAeXp/enmBenuAfH2BenuAgYKHW1xhNTY6gYCGenl/eXp/d3h8XF1hXl1icnF2dHN4WllflJSW',
    'e3qAfHuAent/e3p/YmFnXF1hW1xhenl+gH+Ee3p/e3p/dnV6dHV6eXp8QkJEgoGGenuAfHuBkI+VeHuAeHl+Pj9EgYKGYl9menl/enl/gYCGeXp/eXp/eXp/',
    'XV1lQEBCfn2CfHp/fXuAf36DYmNlbW1vfHuAe3qAfXyBenuAenuAe3qAe3yAfn2CODY7e3p/fHp/ent/ent/e3p/e3l+e3t9X19hZ2dpe3yAent/enuAenuA',
    'enuAeXp/W1xhOTo/eXp+eXp/XWBnX19nXWBpOz5FXWBnXF9oXWBnSU1Wbm11a253V1tkZWhvdnmCd3qBd3qBeHuCfHuBenuAfH2BYGFlW1pgWltgYWBld3h8',
    'b3B1Wltgc3R4c3R4XFtgY2Fment/fH2Be3yAXVxiX15jWlhbfHuAeXp/enqCXV5jYF9kd3Z7XVxhOzo/Xl9kYGFmeXp/ent/fHmAe3yAXV1lVVhfWVlhdnl+',
    'e3p/e3p/XF1ieXp/enuAfn2DX2BlOTg9enl/fHuAfn2CX15kX2BkOzs9YF9le3qAent/ent/enuAfHuDe3p/XV5iUVBVe3t9enl+eXp+e3h/e3qAe3t9XF1f',
    'Ozs9kpKUeXp/e3yBenl/eXp/eXp/ent/XV5iNjc7fHuBeXp/XmJrX2JpODtCOz5FWV1mW15nXF9oS01Zam91bXB3ODtCeXyDd3qBd3qBeHuCdnuBd3yCeHl+',
    'XF9oYGFmREVKYGFmXl1iXFtgcHF2cnF3cXJ3XF1hOjk+P0BCaWhtX2BkX15jYGFlPkA/P0FAeXh9e3p/eXp+eHl9YV9kdHV5ZGRmP0BEYGFmYWBleXp/enuA',
    'e3yAenuAYGNoPD1BYGFmf36De3p/eXp+Xl9kent/d3h9YmFmPT5DPz5DX2NmYWJmYmNoYWJmPj1COzo/XWFkYWJmfH2BfX6AfH2CgYCFW1xhXF1hT05TT1BU',
    'fn2Cenl+eXp+YGBiXWFiXl5gSklOf36Dent/enuAfHuAfHuAeXp/XFxkW15jSEdNYWJnX2BldHd+dXh/d3qDc3Z9Oj9FW15lW2BmOj1EPDxEODtCkJOYlZSc',
    'NTg/XWJoen2EdXqAXF9mWV5kPz5EY2dqj5KZlJWZg4SJPD1CV1ZcYmFmXF1iPTxBmJeck5SYeXp/eXp/e3p/e3p/e3+CdXZ4OTk7eHd9YWBlXl1iYmFmPDtB',
    'jo2Sjo6QP0BEXF1iX2BleXp+ent/X2BlOjtAaGZrc3R5amlvOzxBW1xheHl9dHV5Xl9kPD1BmJmdl5icfX6CeHl+eHl9eXp/fX6AgYGBQUJGWVpfWl1iXV5j',
    'XFxkXF1hQUJGSklOlZmcmJecRkVLOTo8QEBCOjo8bG1xlpiXfX1/PDtBYmNnXV5iWFhgWFtkWl1kXl1jTk5WkZKXeXp+eXp/d3qBd3qBd3qBd3qDOj1EPkFI',
    'OTxDMzY9lJWakpKajZKYjpGaen2Eent/ODtEW15lWl1mOzxBk5SYk5SZd3d/dnmAdnmAdnuBfH2COzo/Oz5DcnN3k5KYfXyCenuAe3yAe3yAenuAenuAent/',
    'PT0/QUFBW1tdQUFBk5SWlpWae3p/eXp/e3yAfn+DTk9RXl9jV1pfOjtAmZide3yAX2BleXp/e3x+Pj1DOTo/OTo/Pj9Eb3B0kJGWenuAe3yBe3qAenuAe3qA',
    'eXp+e3p/QD9FQEFDS0xQhYOIdHV5Pj1CQUBFl5iafH2BfHuAR0ZMS0pPREVHjo+Te3yAe3yAent/Y2JnRkdLPT5CPT5DPDtBPTxCQEFGkZKXeHiAeXp/d3p/',
    'dnmAdnmAd3qBd3qBd3qBOz5Fj5KZdXh/eXp/eHuCkpWad3qDeHuCe3p/YGNqPT1FnZyhkpKaeXyDd3p/d3qBd3qBd3qBd3qBd3qBeHl+PD1CmJmde3qAenuA',
    'eXp/eXp+enl/eXp/e3qCenuAfHuBPj5Ajo+TeHZ5e3iBfXyBlJWZe3yAeXp+ent/YF9kOzxAlJOZfHuBeXp/enqCenuAW1xhenuAe3qAe3yBeXp/QEFFm5ud',
    'e3qAe3qAenuAe3p/enuAe3yBenuAent/XV5inJ2he3yAe3yAe3yAa2xxnZuge3p/e3qAe3qAent/QUBFe3t9fHuAe3yAenuAenuAfH2BVVZalpWafXyCfHuB',
    'aGdsVFVaeXp/d3qBdnmAd3qBd3qBd3qBd3qBd3qBeHuCODtCd3qBeHuCeHuCe3yBeHuCd3qBeHuCeHuCW15lPUBHeHuCeHuCd3qBdnmAd3qBd3qBeHuCeHuC',
    'd3qBd3qBOTo/e3p/ent/enuAeXp+eXp/eHl+enl/enqCenuAe3yAQEBCe3yAent/ent/ent/eXp+ent/e3p/e3p/XVxhPT1Fdnd8ent/eXp+eXp/enl/enqC',
    'fn+DenuAfHuAfX6COjs/k5KXenuAenuAent/eHl+enqCe3yAenqCe3qAQD9EnJugfX6CfHuBfXyCfX6ClJOYenuAent/e3yBent/W1xggoGHe3yBenuAent/',
    'e3yBen6BQ0RIenuAe3yBfXyBfHuBPT5DeHuCd3qBd3qBd3qBd3qBd3qBd3qBd3qBenl+OzpAeHuAeHuCeHuCeHuCeHuCd3qBeHuCeHuCXmFmODtCenqCeHuC',
    'd3qBd3qBd3qBeHuCenqCeHuCeHuCfH2BOTxBeXp/enuAenuAeHl+eXp/eHuAe3yBenuAent/d3Z7PDtAe3yAe3p/enl/eXp/eXp+e3p/enl+fXuAX2BkOzxB',
    'eXp+eXp/eXp+eXp+eHl+e3p/XV5jent/e3yBfn+DOzxBenl/enuAe3yBenuAe3yAe3yBenuAent/eHl9PD1Be3yBe3yBfH2BfHuBfX6CkZKWe3yAenuAe3yA',
    'e3p/YGFlfHuAent/ent/enuAeHuAfX2FPD1BenuAenuAent/ZmZwOzxAe3yBeHuEd3qBeHuCd3qBd3qBeXyDYWJnbm90PT5Cc3R5eHuCeHuCenqCenuAenuA',
    'eXyDe3yBXmFoPj9EX19penqCd3qBd3qBd3qBdXyCeXmBeHuCenl/WltgPT5DfH2BenuAenuAfH2BeXp+fXyBe3yBfn+DYmNncHF1PTxBZWRpeXh9ent/eXp+',
    'enh9e3p/enmBenl+X15jPz5DYF9leXp/eHl+eXp/ent/fX6CenuAent/eHl+WVpfPT5CfX6CeXp/e3yBenl/eXp/fHuAenuAent/fn+DPD1BenuAe3yAe3yB',
    'fH2BZWZrfH2BeXh+eXp/ent/ent/YGFlP0BCent/ent/e3yAfHuAYWJnP0BEfH2CenuAe3qAX2JpOzxBeHuCeHuCeHuCeHuCd3qBdnuBXl9ke3yBa2tzPj9E',
    'XF1iWVheeHd9e3qAcXB2W15lWl1kXl5mOzg/PD1CYWBoWFtieHuCdnmAeHuCe3uDd3p/enqCXl9kXF9mPUBFXl9kfHuBe3qAeXp/e3p/e3yBenl/X19nenl/',
    'cXFzQkJEXl1jX15kent9enl+X15jXVxiXl1iX15jXVxiPTxBYmFmYF9keHl+eHl+e3yAenl/fHuAYWBmYF1kOzg/QEFFXVxhfHuBent/ent/e3qAe3qAenl+',
    'YF9kYWJnQ0JHR0ZLQkNHP0BEREVJRkVKZGVpenl+fHmAfHuAW1xgYGFjQkJEYGFmfnmAent/X15jQ0FGRkZOSElOOjs/OjtAP0BEPj9Eenl/enqCeHuCeHuC',
    'd3qBcnJ6Xl9kXF1iPD1COjtAP0BEYF9kYGFlW1xhW1xhV19iY2JnQD9Fk5SYlJWaOTo/Oz5DX2JpWVxjW15nWVxjWV5kWl1kPj9EcWxoPTs+Nzg9Xl1lfH2C',
    'e3yBent/e3yBgYCGXl1jXl9kPTtAV1hcXVxhYmBlX15jYF5jcW90cG90a2ttXltiQEBCQD9EOzxBPDlAX2BkX2BkX15jYF9kXVxhPT5CQD1EZ2hsOzxAOTg9',
    'XFtge3yAeHx/enuAfXyBYWJmX2BlYWJmTUxRcnF2goOHgIGGgIGFgYKGQUJHY2JneXp/ZWRpY2RoQEFGPDlAPDtAXVxhZGNoOjo8fn+EfoGGa251bG94bG56',
    'am10OjpCWl1kfX6DeXyDeHuCPDtAOzxBVlVaOzxBoqOonZyhjIyMmpqaioqMTE1RPD1CP0BFlZaaenl+d3t+d3yCeHuCeXh9Y2RpOTxDNTg/PD9EjImCiIR7',
    'gnlwgnlyf3hwcm9qOzxBXV5iODk9OTo+Ojs/QEFFQUBFOzxApqepoqKkjY6SkpOVOjo8R0ZLcHF1cXB1Pj5AQUFDmZmZeHh6e3l8e3t9XFthPTxBPz5DQEFF',
    'lJaVjIuQeXh9fHd9eXh9XF1hPz5DW1xgNjc7Ojk+OTo+Pj9DQD9ETk9Tfn+DbWxybm90bm9zbG92bG92b3B1R0hMRUZKQEFFh4aLhoeLbm1zbm1zbnJ1QkNH',
    'bW5ybm90bG92bG94bGx2bG94bHB5bGx0QENKPD9GNTg/NjlAdnd7e3qAPD1BOzxAi4uLiYmJiYmJioqIoqCjWVpfYWJnOzxAenl/e3yAeXp+eXp/d3qBenuA',
    'ent/QEFGgHt1mZOHgX10gntxg3pxgXpygXpwgHxxPD1BOzxBkJGWkpOXk5KXeHl+U1JXPj9De3p/fXuAenuAfHp/ZGNok5OTPDw+Pj4+RkZIj5CSenp8ent/',
    'eXp+eHx9ent/Xl1iYWBleXl7fHuAenuAeXp+enl/enl+Xl1iPD1BT05TmZmZkJGTeHd8bWxxPT5Dg4SGbm90a253am10a251a251bG92bG92cnN3WVhdf4CF',
    'bW5zbW5zbW5ybW5ybm9zXl9jOjs9a251a253a253bG94bG94a253bXB5PDxEZGdwh4qRh4qPeXp/eXp/cHF1PT5AioqKiYmJiYmJioqKYF9lcXB1YmVqPTxB',
    'enuAeXh+eXp/eXp/d3p/enuAe3yBXV5jg3x0g3x0gntzhHtygntzgXpygXpygntzOjk+kZKWent/eXp+eXp+eHl+d3h9PTxCe3p/enuAenuAfX6AfHuAeXp+',
    'eHl+ZWVngICCe3t9ent/e3p/e3p/fHp/fHp/YmFmk5SWe3p/enl+enuAenl+enl+eXp8XFtgP0BEj4+RdnZ4ent/enl+eHl9R0dJgoOHbW11a251am10am10',
    'a251a251b3B1PT5CfXyCbm11a251bW5zbW5ybm52bW5zb250WFdcU1JXa251a251am10VllgVllgVFlfb3J5h4qRc3Z9dXh/eHl+eXp/YF9kOzxAc3R4iYmJ',
    'iYmJjY2NcXB2b3B0YGFmPDtAen2Cent/enuAeXp/fHuAenuAX15jXl9kgnlygXhxhH1zgntxgXp0gXpygntzgXduPDtAe3yAeXp/eXp/eXp/eHl+d3h9QD5D',
    'e3p/ent/fHuAXl9heHl+end+enl+Z2dpZWVnd3h8ent/e3p/e3l+fHp/fXuAYWFjkJCSe3p/enl+e3h/end+fHuAWllebm9zPjk9k5OVe3l+eXp+eXp+e3p/',
    'QUJEbm9za253a253a251am91a251bW11bW5zPT5CbW5zb2x1bW11bW5zbm90bm11bGtzbm1yXVxhOzg/SElORUZLQUBFPDtBOTo+PD9GdHd+cnd9c3Z/c3Z/',
    'eHl+eXp+X2BkW1pfdXZ6cnN3cXB1cXJ2cG90b3B0QkNIkIyBQkFGXF1ifX6Ce3yAenuAXl9kX19nX2BkamVfbGdhgntxgnxwgXpygXpyg3xyaWRgOzxAeXp+',
    'eXp/eXp/e3qAeHl+Y2BnQUBFXl5gYF9ke3p/eXh+end+enl+eHl9XVxiOjs9Xl1ient/fHp/e3t9end+Yl9mYmFmPz9BX19he3p/gYGBTU1NcXB2cnF2XF1f',
    'RERGenp8enl+ent/eXp+eHl9QUFDbm90a251a251a251a251bW11bm1zWVpePD1BbW5zbW5zbW5zbG1ybWx0bGx0b25zXF1fR0dJgIGFaWx1bGx0aWxzaW50',
    'am10am10TlFYcnV8cnV8c3Z9eHl9XV5jXV5jVFVZcHR3XV5jXl1jY2JncHF1QkNHlo+Fg3pxg3xyQUJGX2Bke3yBXl9kXl9kXl9kQEFFbmtmamZdgntxg3xy',
    'gXtvgXpyhH1zaWZfOzs9enqCeXp/eXp/d3h9YWJmY2RmPD0/X2Bid3h9eHl+eHl+eXh+XVxhXl9jRkZIQEBCQEBCX19fenl+enl+Xl1iY2RoSElLTU1PQEBC',
    'SktNb29xXF1ibm1zdHN4ZGRkQUJEYmBlYWBlYGFleHx/dHV6Pj9Db3B0bXF0a251a251a251bW11W1xhQEFFP0NGbW5ybm9zbGx0bGx0bGx2bm90VlpdQkNF',
    'goOHa25zam10am10am10am10am10aW50PD9GaGtycnV8cnV8PD1CXl9kX15kXF1iXVxhXV5iXF9kXGBjOjs/mJGHgntxgntxgntxgnlwPD1CYGFmXl1jPj1D',
    'SElLmpqadnZ4Pz1AbWRdhHtygntxhXxza2RcOjs9PT5CNTY6Ojs/Ozo/VVRZXl9jiYqOjo+TQUFDeHl9dXZ7XFthX15jYWBlPj5AlJWXfHp9fHx+Ozw+X15k',
    'YF9kYF1kQEBAl5eZenl+e3x+amtvbm1yXl5gW1hfW1pfPT8+mZmXnJycUFBSRkZIPj5AQUBFRUVHREVHbW5zbW5zbm9zb3B0V1hcOTg9b3B0b3B0Q0NFVlVd',
    'WFddWFldWVpeWlleODk7b3B0bm1zbW11am10am10am10am10am10a251VVhfPj9ENzpBODtAmJecl5idaGltQEFFQ0RIXV5jXV5iPz5DPD1Cgnxwgntxgntx',
    'gnxwhn10bWhiQUFDPj1ClZWXkpKUent/e3p/aWhtbmljbmdhcGdebWZeOzxAQUBFY2JnkZCVlZaalZaalZaanp6gfX1/d3d/OTk7aGdtZmVqPT0/Ozs9goCD',
    'TEtQe3yBenl+enl+c3R2QEBCYF1kZGJnlpaYfHuAeXp+enl/PT5Abm9xXFlgYF5jQ0JHY2VkfHd9enl+enl/eXl7eHh6eHl9eXh9RENIZGNob25zYWFjXlxh',
    'QEFDbG1ybG1ybm90R0ZLPj1CPj1CPT0/PD0/QkJEcHBybm1zbGx2aWxzam10am10am10am12aWxzam12UFNaXl5oZGdukZKXenqCfHuAfXyBkpOXPT5CXV5j',
    'k5SYkpOVZmVqQEFFgXpwgntxbmdda2ZgWFdTOTc6kpOVenl+ent/eXp+enl+fHuAPT5CPDw+Pj1CPj1CPj5APj9DeHl+eXp+eXp+enuAenuAe3qAfn+DjY2N',
    'Pj5Afn6AlpaYfn2CenuAenl/ent/PDtAenl+fHuAYWBlPz9BQD9EOTk7enp8eXp+enl+enl+XV1fQkJEnp+hmpqcPj5AZ2dpenl+enh9eXh9eHl9eHl9eXh9',
    'eXh9eXp+SUhNg4KKgoOHg4SIRkZIbW5zbmx3WltghYaIgICIbW5ybW5zbm52dHN4TUtQbW5zbW11am10am10am10a251am10aGtyU1ZfS0tTjI2SeXh+dXh/',
    'eHuCenuAe3yAYmNoPD1BmZqeenuAe3yAe3yAfH2BQUJGbGdhbmVebWZgOTo+kJGTe3x+eXp+enl+eXp8eHl9Xl9jPT5AQkJEfnhsg3pxg3lvPD0/ent/e3yA',
    'e3yAe3yAenuAeHuAent/fH1/Q0RIra2veXp/eXp/eXp/eXp/eHl9QEFFX15jXFthPTxBPz9Bnp+jmZmZXl5ge3p/enl+fXyBZGRkk5OVenp8ent/d3Z7Q0NF',
    'fHuBeXp+eXp+eXh9eXh9eXh9e3p/YGFlSEdMg4SIb3B0b3B1b2xzRkRJWVhdPD1BgH+EbW5zbGx0bW5zbW5zbW5zQD5Bb3B0bGx0am10am10am10aWxza251',
    'V1phWVxjTVBXd3h9dHd+dXiBd3qBenuAWltfOTo+kZKWeXp/e3yAe3uDenuAenqCbW5yPTs+U1JQPj9DkpSTeXp+eXp+enl+eXp+eXp+XV5gYWFjPj9Bgnhu',
    'gXhvg3pxg3pxcm1nYmRje3yAent/ent/enuAenuAW19iPj9Bmpudenp8Y2Roent/eXp/eHl9eHl+XF1iQ0FGRERGq6yum5ygenl+fXyCl5eZR0dHYV5lYF9k',
    'kZGRent/eXp+enl/enl+aGdsYmJkWllfeXp+eXh9d3h9eHl9Xl9kR0hKcHF2cHF2b3B1bm52cG91cG91RURJfoGGbW5zbW5zbGx0bGx0bGx0bGx0bW5yQ0RG',
    'U1ZdVlZeWVlhWllhVllgPD1CQEFGQURJfHuBeXh+dHd+dHd+XF9mXF9mXV5jQEFFenuAenuAeHuAenuAenuAenuAeXp+Pj1CNzg9j5CVe3yAenuAenl+eXp+',
    'eXp8YmJkYGBiYmNli4R8g3pxgntxgntxg3xyg31xPj5AYWBmfXyBe3p/XV5jXl9kYGFlPD1Cd3h8eXh+eXp+XV5ieXp/eXh+ent/XV5jOTY9pKSmnp+jfH2B',
    'enuAeXp/fH2BkJCSPDtAPT0/kpOXeXp+enl+end+fXyBX15jPDtAV1hde3p/e3yAXVxiWVpeS0pQgYCFb3B1cXJ3bm52bm54bm52b3B1PTxBgoOHbG1ybGx0',
    'bGx0bGx0bGx0bGx0bm90QkJEZmVqf4CFg4SJgYSLgIOKf4KJaWx1VFRcV1dfd3d/dnl+d3d/Nzg9OzxBPDtBiYqMfHuAe3h/eXp/enuAeXh+YF9lZGNpQ0JH',
    'kpKUeXp/e3p/ent/e3yAX2BkdHV6c3R4XV5gPz9Bg3pxgntxgntxgntxgntxhH1zaGNdP0BCP0BCQEFFQEFFPj9DQUJGZmVqe3qAeXp/eXp/enuAe3qAfHp/',
    'a2pwcG90PDtBoJ2kfXqBenuAfHuBe3p/enuAenuAfHuAR0RLk5KXenl+e3h/e3p/enl+eXh9eHl9QUBFPTxEPjxBUVBVUFFVQ0RGcXJ2cXB2b252bm52bm90',
    'bm90b293RkRJbW5zbG1ya2l0bG1ybG1ybG1ybWx0WFleOzo/hoSJcHB4a251aW50a251a251a253a251PDtDSUdSOzxBOzxBeHuCh4iNPj9DPj9DeXp/enl/',
    'ent/e3p/eXp/W15lW1pgjo+RfHuAe3p/enl/enl+W1xhc3R4cm92dXV3QD5BPz8/hH1zgXpwgntxgntxgnlwhH1zOjo8X2FgkpSTent/fXuAiomOb3B0PT5C',
    'e3yAenmBeXp+enl/enuAYmNoV1hca2xwPj9Em5yhe3qAenuAenuAeXmBeHiAent/XV5jYWJnYWJme3p/e3p/ZGVqdnd8ent/ZGJnOzg/eHl9eHl+eXp/jI2R',
    'Ojs/ZGNob3B1bm90bm90bW5zbm1zcG91b25zbG1xbGx0bG1ybW5zbG1ybm1ybmt0VVZbSktQampya251a251a251a253am12am10a251QkNIXV5jkZKXeHl+',
    'eHuCeHuCeH2De3uDV1pjXWBnenl/enuAX2BlXF9mPj9Dd3h9ent/enl+eXp+e3yBcHR3cXJ3b3B0Pj9BlZaYlJaVamVfaWJYgntxgHxxg3pxbWhkmZuaeX2A',
    'ent/e3qAfHuBe3yBeX2Ae3+CVVZaY2RpeXp+eXp/YWFpZGVpQEFFOTo+Pj1DX2BlfH2BeHuCd3qBeXp/enuAent/X2BlX1xlTk9TYGFld3h8dnd8eXh9X2Bl',
    'bW5yeHl9eHl+eHl+eHl+eHl+eXp+QUFDWVpebW5ybm90WFhgXFtgPT0/c3B3am10bGx0bGx0bW5zbW5ybG1ycHF1WlleaWxza251a251a251am12am10aWxz',
    'am12V1xiZmlwk5Kad3qBeXp/eHuCd3qBen2EX19nOTxDWl1kW2BmWVxjP0BFQkNHYWJnfHuAeXp/enuAent/f36DX15jc3J3Pj5AlpeZenl+e3yBREREbWVi',
    'gXhxbWZecGlhRENIj5CUenuAenuAenuAenuAenuAe3yAYGFmOTlBXF1iXl9kX2BlYWJnPj9Ek5SYfH2Be3qAQEFGfH2CeXp/e3yBe3yBeXp/eXp/XV1lYmNo',
    'P0BEXWBlXF1ieXh+X2BkRUZKjI2ReXp+eXp+eHl+d3h9d3h9dnl+ZWZqP0BEXF1hWltfPz1AQEBCQ0JHPj5AVldbbGx0bGx0bG1ya2xxWllfW1pgPj9DVVZa',
    'a251a251am10am53am10am10a3B2WFlehomQeXp/d3qBd3qBeHuCeHuCd3p/XF9mQUFJPDxEb3B1mZidlZOYkZCWPj9DWVpfeXp/eXp/W1xhXV5jYF9kQUFD',
    'fn5+ent9eHx/eHl+fHuAZWVnPj1CPDtAP0BFOz9CfH2BfHuDeHuAe3yAenuAe3yBe3yAYF9lP0BFlpeclZaaj5CUfn+EPDtBent/d3qBeHuCeHl+OjlBXF9m',
    'eXp/enl/eXh+VlliYGBojI2SoaCmnJuhRkVKPz5ETE1SQkFHeXp/enl+eHl+eHl9d3h9d3h9eXmBYGFlbW5zfXyBiImLfXyBa2xxbG1ycXB1QkJEW1xhVlZe',
    'WltfWllfPz5Df4CFdnd8RkNKXFlgbWx0bW11bW11a251VlZgVVhfQ0RJenqCdnl+dnmAd3qBdnmAeXyBW15nV1pjWl1kkpGXkJOYeXmBeXp/eXp/PD1BYWJn',
    'e3p/fX6DX2BlXl1iOzk8QkNFfH1/e3p/eXh+eXp+e3yAYV9iRUNElYyFY1xWQUBFZ2ZrfH2BenuAe3yAe3qAfnuCYGFmQEFGlpaYlJOYent/d3yCdXh/Pz5G',
    'eHiAd3qBeXyDe3qAOjtAXWBnXF9oWVxlWl1kSktPhYaLkpOXeXp/fHuAfHuBenl+XV5jQEFFeXp/eHd9d3h9d3h9d3h9eHl+W1xhQ0RIhYSJbG1ybG1ybGx0',
    'am10am10bm90Pj9BQD5DPTxBOTg9eXh9fn2DbGx0bm11cG91Pz5DV1hdampyWFleW1tjXFxkOjk/QkNIY2NreHuAdnmAdnmAWl1kXF9mXWBnO0BGcXR7d3qB',
    'eXp/d3p/eXp/enuAeXp+QUJGOTo+OTg9ZmZmm5iTg31xfnhsPj5AZmdpenl+eXp+W19gPT5AlI2Hg3xyg3xydGtmP0BEW1xgZ2hsXl9jYWBmXl9kOjk/Ojk+',
    'kJGWenuAd3qBd3p/d3qDdXh/PD9GdXqAd3qDfX2FPj1FNzg9jZCXlpmgPUFENzg9eXp/dnmCo6SoeXp/eXp/dnmAd3h9Wl1iWlpid3h9eHl7eHl9Xl9kW1xh',
    'QEFGh4aMbWx0am10am10am10am10am10am10bm1yTUxRhYSJamtvbG1ybGx0bGx0bW5zbW11cHB4PUBFPT5DQEFGenqChYWNbG90a251SUpPUFFWWVxjV1ph',
    'ODtCODtCOz5DPD9Gent/d3qBd3qBdnuBd3qBd3qBdXh9YGFlPj1Clo2Egnxwg3xygntzgntzlI2FQ0NDX2BkX2BiPT5AlIuEg3pxg3xyg3xyhH5ybmddPT5C',
    'OzxAPD1CPD1CP0BEPT5Df4CFenuAeHuCd3qBdXqAdnmAd3qBSkpSWFdfYGNsOz5FjpGYe36Fen2EeXyDT1JbOjpCd3qBd3qBdnl+dnmAeXmBd3qBZmdsampy',
    'QEFGOz5DPj9DQEFFQEFGQUJHQEFGgYGJam10am10am10am10am10am10am10bG1ySUhNgoOFbm9zbGx0bGx0bGx0bW11bW11bm52V1ZehYaKgYSLa253bG92',
    'bG92bG92PT5DR0VQOTo/OTo/d3qBd3qBW19oQENKdnmAdnmAd3qBdXqAdnmAfH2BcnJ6a2xxdXJthH1zmJGHgntzgntzgnt1gntxf3ZtOjk+Pj9DmI+IhH5y',
    'g3xyg31xgntxbWZea2ZgOzo/eHl9eXp/eXp/enl+V1phXWBnfXyCd3qDdnmAdnmAdHd+WVxlb3N8PD9GiIuUd3qBdnmAeHuCeHuCeHuCeHuCNzpBdnmAdnmA',
    'dXh/eHl+eHl+eXp/WVxjbW11XmFokZKXeHl+eHl+eHl+eXh+Ojk/bm54am10am10am10am10am10am10a251a2tzOzo/a2xxbW11bGx0bW11bGx0bGx0bGx0',
    'V1ZbNzg9aGtybG92bG94bG94bG94a251VFdeRUhPdHR8dHeAd3qBd3qBX2JpOz5FXWBneXp+d3qBdnuBW1lkcHF2cHN4YWJngHlxg3pzgnt1gntzgntzgHlx',
    'g3x0gXpwa2RecmligXhxgntxg3xyg3xygnlwbmdfa2ZgPz5Ee3p/eXp/eXp/eXp/Y2JoX2JpXF9md3qBdnmAdXh/WVxlbXB5amx5NzpBdnmAd3qBd3qBdnmC',
    'eHuAf3+HYGNqPD9Gd3qDdnmAdnmAeHl+WFtkWFticHN6bnF6VllgkJCYeXh+d3h9eHl+eHl+X19nbG92am10a2t1am10am10am10am10bW13WVpfOzo/a2xx',
    'am1yam10am10bWx0a2tzbGx0WFldYmBlbG92a251a25za253bG56bG94VFdgPTxEc3Z9dHd+dnmCXF9mXWBnXF9mdnmAXmFqd3d/eXp/bnF4bm52cXJ3P0BE',
    'bGVfgXpygntzgXpygntzgntzgXpwamVfbmdhPz1Ahn10g3pxg3xyb2hibmdfbmdfZ2JcPT5Dent/ent/YmFmYWJnXGBpPz5EX2JpXF9mX2JpS05Xam53a215',
    'Wl5naWxzdnmAdnmAd3qBd3qBeHuCeHuCdnuBW15nXF9mXF9mXFxmc3Z9cHN6V1phbHF3cXR7XVxkZGVqd3h9d3h9eXp/Xl9kYWJnOzxBV1dham10a2tzam10',
    'bW11WFdfV1phWVpfT1BVcG91a2tza2tzbGtzbGx2bWx0VVVdOjk+gIGGa251a251a251a251a251bXB3VFlfODk+dXh/dHd+XmFoX2JpOTlBdnmAdXh/dXiB',
    'W15lW15jcnN4cHB4XV5iPD1CbGdjamVfgntxgX10gHxzgXpwa2Zga2ZgaWRgPz5EbWZcbmdfbWlgbGdhbGdhbmljPDtDPT5CZWZqYGNqYGNqYGBoPD1BPUFE',
    'W15nXGBpXF9mTE9Ya294amx4ODxFeHuCdnmAdXh/dnmAd3qBd3qBdXh/Xl5mXmFoQ0ZPV1pjWl1kWV5iaXB2cXJ3cXR7VllgOztDQD9EYGNoXmFoX19nYGBo',
    'OzxAPD1CWlpiWVhga3B2bG92V1pjV1pfV1phWVxhTE1RS0xRbm9zbGx0bGx0VldcV1hdXGBjQD9EWVhgbXB3a251a251a251a251VlthVVhhP0JLYmJqXWBn',
    'dXh/d3qBe36Fc3Z9WVxjXF9mYGBqWV1mQUBGPD1CjY6SjY6SQEBCOzk+aGNda2Zga2ZgaGNgOTo+Z2htYGFlg4KHgYGDQD9EPTxBbmVgU1BLPUFEm5ygl5Wa',
    'fX2Fd3qBd3qBd3qBeXyDd3qDOjtAXWBnW2BmOTxDOTxDOz5FjI+WkJOaPkFKW15ndXh/d3qBWVxjXmFqOTxDZGVqj5KZkZKXf4KLODtCWVxjXF9mW15lOz5F',
    'jpGYkpOYeHl9dnmAdnmAdHeAeHuCd3p/PT5DVllgV1phV1phV1phV1phQD9ERkZOk5SZmJmdS0lOOzo/Pz1CQD9Famtvi4yRc3R5PT5DW1tjV1phWVxjVVdj',
    'U1ZdVlliTVBXjpGYdnmAdXh/d3qBeHuCd3qBeHuCOzxBPD1CPj9DOj1Ck5KYkZKXe3yAfH2BeXp/fXyBQUJGbWhkQ0JHOTo+j46WeXp/YF9lfXyBe3yAfH2C',
    'enuAQEBIQEFFbnF2k5SZe3uDeHuCeHuCeHuCeHuCd3qDdXqAP0JJPD9GPD9GOz5Hi5CWjZGaj5KZjZCZd3qBeHuCQURLW15lWVxjNThBkJOakJCYdXh/dnmA',
    'dnmAeHiAeHuAOzxBPDxIeHd9kJOceHuCdnmAdnmAdnmAdnl+dnmAdHd+PD1CQUBGP0JJeXyDbnF4Pj9EPj9DkZKXe3qAe3yBR0ZMSUpPR0hNjY6TeHl+enuA',
    'eHl+Xl5mQD9EOzxBOjtAPj1DPj9EOz5Di46XdnmAeHuCeHuCd3yCd3qDeHuCeHuCeXyDPT5DjY6TeHl+fXyBfH2BlZSafH2BenuAenuAYGFmPT5CkZKWe3yA',
    'enuAeXp/fn2DXl1je3qAenuAe3yBeXp/QD9FmJedd3qDdnmAeHuCeHuCd3qBdnmCd3qBd3qBeXyDOz5Fi5CWc3h+d3qBeXyFj5KZd3qBd3qBd3qBXWBpOz5H',
    'k5adjpGadnmAd3qBdnmAdnmAdHl/dXh/dnmAdXh/PD9EkpOYdnmAdnmCdnmAdnmAdXh/dnmAdnmAdXh/WF1jkJOad3p/d3qBdXh9aGhwl5icenl/enl/enuA',
    'eXp/RkVKeXp+eXp/eXp/eXp/eXmBfHuBSUpOjI2SeHuAeHuEYGNoU1ZdeXmBd3qBd3qBeHuCeHuCeHuCeHuCeHuCeXyDPT5DfXyCeXyDe3yBe3yBeXyBe3yB',
    'enuAenuAYWJmP0BEeXp/enuAent/enuAe3qAfHuAfn+Ee3yBe3uDfH2CPj9EfXyCeHuCd3qBdnmAd3qBd3qBd3qBd3qBd3qBeXyDPkFIeHuCeHuCeHuCeHuC',
    'd3qBd3qBd3qBd3qBXWBnPD9IeHuCdnmAdXqAdnmAdnmAdnmAdnmAdXh/dnmAd3qBPD9EeHl+dnmAdnmAdnmAdnmAdnmAdnmAdnmAd3qBQD9FlJScd3qBdnmA',
    'eXmDfH2Bk5KXe3yAe3yAeXp/eXp/Wltgfn2DeXp/ent/enl/eXp+enuAOjtAe3yAeHuCeHuCeXmBQkFJeHuCd3qBd3qBd3qB',
].join('');
const COBBLE_ATLAS_RGB_BYTES = Uint8Array.from(atob(COBBLE_ATLAS_RGB_BASE64), character => character.charCodeAt(0));
if (COBBLE_ATLAS_RGB_BYTES.length !== COBBLE_ATLAS_SIZE.width * COBBLE_ATLAS_SIZE.height * 3) {
    throw new Error('Fallback RGB da folha COBBLE tem tamanho inválido.');
}
// Cada célula quadrada do arquivo enviado é atribuída a uma direção do bloco.
export const COBBLE_ATLAS_FACE_CELLS = Object.freeze([
    Object.freeze({ face: '+Z', tile: TILE.COBBLE, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+X', tile: TILE.COBBLE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '+Y', tile: TILE.COBBLE_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 }),
    Object.freeze({ face: '-Z', tile: TILE.COBBLE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-X', tile: TILE.COBBLE_SIDE_X_NEG, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 }),
    Object.freeze({ face: '-Y', tile: TILE.COBBLE_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 }),
]);
export const COBBLE_TILE_TO_FACE = Object.freeze(Object.fromEntries(
    COBBLE_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
));
const FACE_BY_NAME = Object.freeze(Object.fromEntries(COBBLE_ATLAS_FACE_CELLS.map(cell => [cell.face, cell])));
const wrapCell = value => ((Math.trunc(value) % TILE_PX) + TILE_PX) % TILE_PX;

/** RGB opaco de um texel da folha lógica 96×64, com wrap da folha inteira. */
export function cobbleAtlasPixel(x, y) {
    const u = ((Math.trunc(x) % COBBLE_ATLAS_SIZE.width) + COBBLE_ATLAS_SIZE.width) % COBBLE_ATLAS_SIZE.width;
    const v = ((Math.trunc(y) % COBBLE_ATLAS_SIZE.height) + COBBLE_ATLAS_SIZE.height) % COBBLE_ATLAS_SIZE.height;
    const offset = (v * COBBLE_ATLAS_SIZE.width + u) * 3;
    return [...COBBLE_ATLAS_RGB_BYTES.subarray(offset, offset + 3)];
}

/** RGB de uma face; fora de 32×32 repete o recorte sem retocar os pixels. */
export function cobbleFacePixel(face, x, y) {
    const cell = FACE_BY_NAME[face] ?? FACE_BY_NAME['+Z'];
    return cobbleAtlasPixel(cell.x + wrapCell(x), cell.y + wrapCell(y));
}

/** URL com hash do conteúdo; a cópia síncrona acima é o fallback sem DOM. */
export function cobbleAtlasAssetUrl(base = import.meta.url) {
    const path = COBBLE_ATLAS_ASSET.replace(/^\.\//, '');
    const version = ASSET_VERSIONS?.[path];
    return new URL(version ? `${COBBLE_ATLAS_ASSET}?v=${version}` : COBBLE_ATLAS_ASSET, base).href;
}

let atlasImagePromise;
/** Carregamento opcional; falha ou ausência de Image preserva o fallback. */
export function loadCobbleAtlasImage(ImageClass = globalThis.Image) {
    if (typeof ImageClass !== 'function') return Promise.resolve(null);
    if (atlasImagePromise) return atlasImagePromise;
    atlasImagePromise = new Promise(resolve => {
        try {
            const image = new ImageClass();
            image.onload = () => resolve(image.naturalWidth === COBBLE_ATLAS_SOURCE_SIZE.width && image.naturalHeight === COBBLE_ATLAS_SOURCE_SIZE.height ? image : null);
            image.onerror = () => resolve(null);
            image.src = cobbleAtlasAssetUrl();
        } catch {
            resolve(null);
        }
    });
    return atlasImagePromise;
}
