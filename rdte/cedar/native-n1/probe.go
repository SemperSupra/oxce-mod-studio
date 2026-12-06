// Original Cedar native executable, no dependencies outside Go standard library.
package main

import (
 "fmt"
 "os"
 "runtime"
)
func main(){
 mode:="compute"
 if len(os.Args)>1 {mode=os.Args[1]}
 switch mode {
 case "compute":
  fmt.Printf("cedar-native:%s:%s:%d\n",runtime.GOOS,runtime.GOARCH,(13*17)+11)
 case "env":
  value:=os.Getenv("CEDAR_NATIVE_TEST")
  if value=="" {fmt.Fprintln(os.Stderr,"cedar-native-env-denied");os.Exit(27)}
  fmt.Printf("cedar-native-env:%s\n",value)
 default:
  fmt.Fprintln(os.Stderr,"cedar-native-mode-unsupported")
  os.Exit(23)
 }
}
